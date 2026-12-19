// Emit a minimal atlas projection from an already verified NLM gzip file.
// Build with: c++ -O3 -std=c++17 compact_xml.cpp -lexpat -lz -o compact_xml
#include <algorithm>
#include <cctype>
#include <cstdio>
#include <expat.h>
#include <iostream>
#ifdef COMPACT_LIBDEFLATE
#include <cstring>
#include <fstream>
#include <memory>
#endif
#include <regex>
#include <string>
#include <string_view>
#include <vector>
#include <zlib.h>

enum class Field { none, pmid, deleted, year, medline_date, title, abstract, type };

struct Parser {
    std::vector<std::string_view> path;
    std::vector<unsigned> mesh;
    std::string text, pmid, year, medline_date;
    int capture_depth = 0;
    Field field = Field::none;
    std::size_t abstract_length = 0;
    bool retracted = false;
};

std::string_view attribute(const char** attrs, std::string_view key) {
    for (; *attrs; attrs += 2)
        if (attrs[0] == key) return attrs[1];
    return {};
}

bool matching(const Parser& p, std::initializer_list<std::string_view> suffix) {
    return p.path.size() >= suffix.size() &&
           std::equal(suffix.begin(), suffix.end(), p.path.end() - suffix.size());
}

void capture(Parser& p, Field field) {
    p.field = field;
    p.capture_depth = p.path.size();
    p.text.clear();
}

void begin(void* data, const char* tag, const char** attrs) {
    // Expat owns tag memory only for the duration of this callback.
    // Assign stable literals for the handful of path segments we inspect.
    const std::string_view name(tag);
    auto& p = *static_cast<Parser*>(data);
    static constexpr std::string_view tags[] = {
        "PubmedArticle", "MedlineCitation", "Article", "Journal", "JournalIssue", "PubDate",
        "PMID", "Year", "MedlineDate", "ArticleTitle", "Abstract", "AbstractText",
        "PublicationTypeList", "PublicationType", "MeshHeadingList", "MeshHeading",
        "DescriptorName", "CommentsCorrectionsList", "CommentsCorrections", "DeleteCitation",
    };
    auto found = std::find(std::begin(tags), std::end(tags), name);
    p.path.push_back(found == std::end(tags) ? std::string_view{} : *found);
    if (p.field != Field::none) return;
    if (name == "PubmedArticle") {
        p.pmid.clear(); p.year.clear(); p.medline_date.clear(); p.mesh.clear();
        p.abstract_length = 0; p.retracted = false;
    } else if (name == "PMID") {
        if (matching(p, {"PubmedArticle", "MedlineCitation", "PMID"})) capture(p, Field::pmid);
        if (matching(p, {"DeleteCitation", "PMID"})) capture(p, Field::deleted);
    } else if ((name == "Year" || name == "MedlineDate") &&
               matching(p, {"Article", "Journal", "JournalIssue", "PubDate", name})) {
        capture(p, name == "Year" ? Field::year : Field::medline_date);
    } else if (name == "ArticleTitle" && matching(p, {"MedlineCitation", "Article", name})) {
        capture(p, Field::title);
    } else if (name == "AbstractText" && matching(p, {"Article", "Abstract", name})) {
        capture(p, Field::abstract);
        auto label = attribute(attrs, "Label");
        if (!label.empty()) { p.text.assign(label); p.text += ": "; }
    } else if (name == "PublicationType" && matching(p, {"Article", "PublicationTypeList", name})) {
        capture(p, Field::type);
    } else if (name == "DescriptorName" && matching(p, {"MedlineCitation", "MeshHeadingList", "MeshHeading", name})) {
        auto ui = attribute(attrs, "UI");
        if (ui.size() > 1 && ui[0] == 'D' && std::all_of(ui.begin()+1, ui.end(), [](char c){ return c >= '0' && c <= '9'; }))
            p.mesh.push_back(std::stoul(std::string(ui.substr(1))));
    } else if (name == "CommentsCorrections" && matching(p, {"MedlineCitation", "CommentsCorrectionsList", name})) {
        auto type = attribute(attrs, "RefType");
        p.retracted = p.retracted || type == "RetractionIn" || type == "RetractionOf";
    }
}

unsigned code_point(std::string_view text, std::size_t& i) {
    unsigned lead = static_cast<unsigned char>(text[i++]);
    if (lead < 128) return lead;
    unsigned n = lead < 224 ? 1 : lead < 240 ? 2 : 3;
    unsigned result = lead & (127 >> (n + 1));
    for (unsigned j = 0; j < n; ++j)
        result = (result << 6) | (static_cast<unsigned char>(text[i++]) & 63);
    return result;
}

bool whitespace(unsigned cp) {
    return (cp >= 9 && cp <= 13) || (cp >= 28 && cp <= 32) || cp == 133 || cp == 160 || cp == 5760 ||
           (cp >= 8192 && cp <= 8202) || cp == 8232 || cp == 8233 || cp == 8239 || cp == 8287 || cp == 12288;
}

std::string normalized(std::string_view text, std::size_t* length = nullptr) {
    std::string result;
    bool space = false;
    std::size_t count = 0;
    for (std::size_t i = 0; i < text.size();) {
        auto start = i;
        if (whitespace(code_point(text, i))) {
            space = !result.empty();
        } else {
            if (space) { result += ' '; ++count; }
            result.append(text.substr(start, i - start));
            space = false; ++count;
        }
    }
    if (length) *length = count;
    return result;
}

void characters(void* data, const char* text, int length) {
    auto& p = *static_cast<Parser*>(data);
    if (p.field != Field::none) p.text.append(text, length);
}

bool digits(const std::string& s) {
    return !s.empty() && s.find_first_not_of("0123456789") == std::string::npos;
}

void end(void* data, const char* tag) {
    auto& p = *static_cast<Parser*>(data);
    const std::string_view name(tag);
    if (p.field != Field::none && p.capture_depth == static_cast<int>(p.path.size())) {
        static const std::regex retracted_title("^retract(ed|ion)", std::regex::icase);
        std::size_t length = 0;
        auto text = normalized(p.text, &length);
        switch (p.field) {
            case Field::pmid: p.pmid = std::move(text); break;
            case Field::deleted: if (digits(text)) std::cout << text << "\t0\t0\t1\t\n"; break;
            case Field::year: p.year = std::move(text); break;
            case Field::medline_date: p.medline_date = std::move(text); break;
            case Field::title: p.retracted = p.retracted || std::regex_search(text, retracted_title); break;
            case Field::abstract:
                if (length) p.abstract_length += length + (p.abstract_length != 0);
                break;
            case Field::type:
                std::transform(text.begin(), text.end(), text.begin(), [](unsigned char c){ return std::tolower(c); });
                p.retracted = p.retracted || text.find("retract") != std::string::npos ||
                    text.find("withdrawn publication") != std::string::npos;
                break;
            case Field::none: break;
        }
        p.field = Field::none;
    }
    if (name == "PubmedArticle" && digits(p.pmid)) {
        static const std::regex year_pattern(R"(\b([0-9]{4})\b)");
        std::smatch match;
        const auto& source = p.year.empty() ? p.medline_date : p.year;
        int year = std::regex_search(source, match, year_pattern) ? std::stoi(match[1]) : 0;
        if (year < 1800 || year > 2100) year = 0;
        std::sort(p.mesh.begin(), p.mesh.end());
        p.mesh.erase(std::unique(p.mesh.begin(), p.mesh.end()), p.mesh.end());
        std::cout << p.pmid << '\t' << year << '\t' << (year && p.abstract_length >= 80 && !p.retracted) << "\t0\t";
        const char* sep = "";
        for (unsigned id : p.mesh) { std::cout << sep << id; sep = ","; }
        std::cout << '\n';
    }
    p.path.pop_back();
}

#ifdef COMPACT_LIBDEFLATE
#include "compact_xml_fast.hpp"
#endif

int main(int argc, char** argv) {
    if (argc != 2) return 2;
    std::ios::sync_with_stdio(false);
    Parser state;
    XML_Parser parser = XML_ParserCreate(nullptr);
    gzFile input = gzopen(argv[1], "rb");
    if (!input || !parser) return 2;
    XML_SetUserData(parser, &state);
    XML_SetElementHandler(parser, begin, end);
    XML_SetCharacterDataHandler(parser, characters);
    XML_SetParamEntityParsing(parser, XML_PARAM_ENTITY_PARSING_NEVER);
#ifdef COMPACT_LIBDEFLATE
    std::string projected;
    if (project_xml(argv[1], projected)) {
        XML_ParserFree(parser);
        gzclose(input);
        std::cout << projected;
        return std::cout.good() ? 0 : 1;
    }
#endif
    constexpr int block = 1 << 18;
    bool okay = true;
    while (okay) {
        void* buffer = XML_GetBuffer(parser, block);
        int size = buffer ? gzread(input, buffer, block) : -1;
        if (size < 0) { okay = false; break; }
        if (XML_ParseBuffer(parser, size, size == 0) != XML_STATUS_OK) {
            std::cerr << XML_ErrorString(XML_GetErrorCode(parser)) << " at line " << XML_GetCurrentLineNumber(parser) << '\n';
            okay = false;
        }
        if (size == 0) break;
    }
    XML_ParserFree(parser);
    return (gzclose(input) == Z_OK && okay && std::cout.good()) ? 0 : 1;
}
