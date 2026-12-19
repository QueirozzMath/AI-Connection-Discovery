// Fast path for canonical NLM XML. Noncanonical input uses the full SAX parser.
// Included after the SAX whitespace and normalization helpers.
extern "C" {
struct libdeflate_decompressor;
libdeflate_decompressor* libdeflate_alloc_decompressor();
int libdeflate_gzip_decompress(libdeflate_decompressor*, const void*, size_t, void*, size_t, size_t*);
void libdeflate_free_decompressor(libdeflate_decompressor*);
}

std::string_view element(std::string_view xml, std::string_view name) {
    std::string start = "<" + std::string(name);
    std::string stop = "</" + std::string(name) + ">";
    auto pos = xml.find(start);
    while (pos != xml.npos) {
        if (pos + start.size() >= xml.size()) return {};
        char next = xml[pos + start.size()];
        if (next == '>' || next == ' ') {
            auto end = xml.find(stop, pos + start.size() + 1);
            return end == xml.npos ? std::string_view{} : xml.substr(pos, end - pos + stop.size());
        }
        pos = xml.find(start, pos + start.size());
    }
    return {};
}

struct RawElement {
    std::string_view attributes;
    std::string_view body;
};

RawElement content(std::string_view whole) {
    if (whole.empty()) return {};
    auto start = whole.find('>');
    auto stop = whole.rfind("</");
    if (start == whole.npos || stop == whole.npos || stop <= start) return {};
    return {whole.substr(0, start), whole.substr(start + 1, stop - start - 1)};
}

std::string_view value_of(std::string_view attrs, std::string_view key) {
    auto pos = attrs.find(key);
    if (pos == attrs.npos) return {};
    attrs.remove_prefix(pos + key.size());
    return attrs.substr(0, attrs.find('"'));
}

bool append_text(std::string& output, std::string_view text) {
    while (!text.empty()) {
        auto mark = text.find_first_of("<&\r");
        output.append(text.substr(0, mark));
        if (mark == text.npos) return true;
        text.remove_prefix(mark);
        if (text[0] == '<') {
            auto end = text.find('>');
            if (end == text.npos) return false;
            text.remove_prefix(end + 1);
        } else if (text[0] == '\r') {
            output += '\n';
            text.remove_prefix(text.substr(0,2) == "\r\n" ? 2 : 1);
        } else {
            auto end = text.find(';');
            if (end == text.npos) return false;
            auto entity = text.substr(1, end - 1);
            if (entity == "amp") output += '&';
            else if (entity == "lt") output += '<';
            else if (entity == "gt") output += '>';
            else if (entity == "quot") output += '"';
            else if (entity == "apos") output += '\'';
            else return false;
            text.remove_prefix(end + 1);
        }
    }
    return true;
}

bool project_article(std::string_view citation, std::string& result) {
    auto pmid = content(element(citation, "PMID")).body;
    if (pmid.empty() || pmid.find_first_not_of("0123456789") != pmid.npos) return false;
    auto article = element(citation, "Article");
    auto journal = element(article, "Journal");
    auto issue = element(journal, "JournalIssue");
    auto date = content(element(issue, "PubDate")).body;
    auto year_text = content(element(date, "Year")).body;
    if (year_text.empty()) year_text = content(element(date, "MedlineDate")).body;
    int year = 0;
    if (year_text.size() == 4 && year_text.find_first_not_of("0123456789") == year_text.npos) {
        for (char digit : year_text) year = year * 10 + (digit - '0');
        if (year < 1800 || year > 2100) year = 0;
    } else if (!year_text.empty()) {
        static const std::regex pattern(R"(\b([0-9]{4})\b)");
        std::match_results<std::string_view::const_iterator> match;
        if (std::regex_search(year_text.begin(), year_text.end(), match, pattern)) {
            year = std::stoi(match[1]);
            if (year < 1800 || year > 2100) year = 0;
        }
    }
    auto headings = content(element(citation, "MeshHeadingList")).body;
    std::vector<unsigned> ids;
    constexpr std::string_view descriptor = "<DescriptorName ";
    while (true) {
        auto pos = headings.find(descriptor);
        if (pos == headings.npos) break;
        headings.remove_prefix(pos + descriptor.size());
        auto end = headings.find('>');
        if (end == headings.npos) return false;
        auto id = value_of(headings.substr(0, end), "UI=\"D");
        if (!id.empty() && id.size() <= 9 && id.find_first_not_of("0123456789") == id.npos) {
            unsigned num = 0;
            for (char digit : id) num = num * 10 + (digit - '0');
            ids.push_back(num);
        }
        headings.remove_prefix(end + 1);
    }
    bool eligible = false;
    if (year) {
        auto abstract = content(element(article, "Abstract")).body;
        std::string combined;
        while (!abstract.empty()) {
            auto segment = element(abstract, "AbstractText");
            if (segment.empty()) break;
            auto part = content(segment);
            auto label = value_of(part.attributes, " Label=\"");
            if (!label.empty()) {
                if (!append_text(combined, label)) return false;
                combined += ": ";
            }
            if (!append_text(combined, part.body)) return false;
            combined += ' ';
            abstract.remove_prefix(segment.data() - abstract.data() + segment.size());
        }
        std::size_t length = 0;
        if (combined.size() >= 80) normalized(combined, &length);
        if (length >= 80) {
            auto corrections = element(citation, "CommentsCorrectionsList");
            bool retracted = corrections.find("RefType=\"RetractionIn\"") != corrections.npos ||
                             corrections.find("RefType=\"RetractionOf\"") != corrections.npos;
            std::string title;
            if (!append_text(title, content(element(article, "ArticleTitle")).body)) return false;
            auto normalize_lowercase = [](std::string text) {
                text = normalized(text);
                std::transform(text.begin(), text.end(), text.begin(), [](unsigned char c){ return std::tolower(c); });
                return text;
            };
            title = normalize_lowercase(std::move(title));
            retracted = retracted || title.compare(0, 9, "retracted") == 0 || title.compare(0, 10, "retraction") == 0;
            auto types = content(element(article, "PublicationTypeList")).body;
            while (!retracted && !types.empty()) {
                auto segment = element(types, "PublicationType");
                if (segment.empty()) break;
                std::string type;
                if (!append_text(type, content(segment).body)) return false;
                type = normalize_lowercase(std::move(type));
                retracted = type.find("retract") != type.npos || type.find("withdrawn publication") != type.npos;
                types.remove_prefix(segment.data() - types.data() + segment.size());
            }
            eligible = !retracted;
        }
    }
    result.append(pmid);
    result += '\t';
    result += std::to_string(year);
    result += eligible ? "\t1\t0\t" : "\t0\t0\t";
    std::sort(ids.begin(), ids.end());
    ids.erase(std::unique(ids.begin(), ids.end()), ids.end());
    const char* sep = "";
    for (auto id : ids) { result += sep; result += std::to_string(id); sep = ","; }
    result += '\n';
    return true;
}

bool project_xml(const char* filename, std::string& result) {
    std::ifstream file(filename, std::ios::binary | std::ios::ate);
    if (!file || file.tellg() < 4) return false;
    std::vector<unsigned char> compressed(file.tellg());
    file.seekg(0);
    if (!file.read(reinterpret_cast<char*>(compressed.data()), compressed.size())) return false;
    unsigned size = 0;
    for (int i=0; i<4; ++i)
        size |= unsigned(compressed[compressed.size() - 4 + i]) << (8*i);
    if (size > 600 * 1024 * 1024) return false;
    std::unique_ptr<char[]> xml(new char[size]);
    auto* decoder = libdeflate_alloc_decompressor();
    if (!decoder) return false;
    size_t written = 0;
    auto code = libdeflate_gzip_decompress(decoder, compressed.data(), compressed.size(), xml.get(), size, &written);
    libdeflate_free_decompressor(decoder);
    if (code || size != written) return false;
    std::string_view data(xml.get(), size);
    if (data.find("<![CDATA[") != data.npos || data.find("<!--") != data.npos) return false;
    auto start = data.find("<PubmedArticleSet>");
    if (start == data.npos) return false;
    data.remove_prefix(start + strlen("<PubmedArticleSet>"));
    result.clear();
    do {
        auto nonspace = data.find_first_not_of("\n\r\t ");
        if (nonspace == data.npos) return false;
        data.remove_prefix(nonspace);
        if (data.substr(0, 19) == "</PubmedArticleSet>") {
            return data.substr(19).find_first_not_of("\n\r\t ") == data.npos;
        }
        if (data.substr(0, 15) == "<PubmedArticle>") {
            constexpr std::string_view close = "</PubmedArticle>";
            auto end = data.find(close);
            if (end == data.npos) return false;
            auto citation = element(data.substr(0,end), "MedlineCitation");
            if (!project_article(citation, result)) return false;
            data.remove_prefix(end + close.size());
        } else if (data.substr(0, 16) == "<DeleteCitation>") {
            return false;
        } else if (data.substr(0, 19) == "<PubmedBookArticle>") {
            auto book = element(data, "PubmedBookArticle");
            if (book.empty()) return false;
            data.remove_prefix(book.size());
        } else {
            return false;
        }
    } while (!data.empty());
    return false;
}
