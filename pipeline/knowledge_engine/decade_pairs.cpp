// Visit the dense triangular accumulator once and write lossless directed rows.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>
#include <utility>
#include <vector>
#include <zlib.h>

namespace {
using Edge = std::pair<uint16_t, uint32_t>;
void varint(std::vector<uint8_t>& bytes, uint32_t value) {
    while (value >= 128) {
        bytes.push_back(static_cast<uint8_t>(value) | 128);
        value >>= 7;
    }
    bytes.push_back(static_cast<uint8_t>(value));
}
}

extern "C" int write_decade(unsigned size, unsigned bucket_size, const uint32_t* weights,
                           const uint32_t* frequencies, const char* output, const char* header) {
    if (size > 65535 || !bucket_size) return 0;
    std::vector<std::vector<Edge>> rows(size);
    size_t offset = 0;
    for (unsigned b = 0; b < size; ++b) {
        if (rows[b].empty() && !frequencies[b]) {
            offset += b;
            continue;
        }
        for (unsigned a = 0; a < b; ++a) {
            auto weight = weights[offset + a];
            if (!weight) continue;
            if (weight > std::min(frequencies[a], frequencies[b])) return 0;
            rows[a].emplace_back(b, weight);
            rows[b].emplace_back(a, weight);
        }
        offset += b;
    }
    const auto path = std::string(output) + "/";
    FILE* overview = std::fopen((path + "summary.tsv").c_str(), "w");
    if (!overview) return 0;
    for (unsigned start = 0; start < size; start += bucket_size) {
        auto end = std::min(size, start + bucket_size);
        std::vector<uint8_t> bytes;
        const auto checksum = std::string(header);
        bytes.insert(bytes.end(), checksum.begin(), checksum.end());
        varint(bytes, start);
        varint(bytes, end);
        for (unsigned a = start; a < end; ++a) {
            auto& row = rows[a];
            std::sort(row.begin(), row.end());
            varint(bytes, row.size());
            int previous = -1;
            for (const auto& [b, weight] : row) {
                varint(bytes, b - previous);
                previous = b;
            }
            // Keeping count and rank streams separate helps gzip compress repeated small counts.
            std::vector<std::pair<double, Edge>> best;
            for (const auto& edge : row) {
                const auto [b, weight] = edge;
                varint(bytes, weight);
                const auto score = weight / std::sqrt(double(frequencies[a]) * frequencies[b]);
                std::pair<double, Edge> ranked(score, edge);
                if (best.size() < 3 || ranked > best.back()) {
                    best.push_back(ranked);
                    std::sort(best.begin(), best.end(), std::greater<>());
                    if (best.size() > 3) best.pop_back();
                }
            }
            std::fprintf(overview, "%u\t%u\t%zu", a, frequencies[a], row.size());
            for (const auto& [_, edge] : best) std::fprintf(overview, "\t%u\t%u", edge.first, edge.second);
            std::fputc('\n', overview);
        }
        // Missing buckets are explicitly listed as empty in the published period summary.
        if (std::all_of(rows.begin() + start, rows.begin() + end, [](const auto& r) { return r.empty(); }))
            continue;
        const auto name = path + std::to_string(start / bucket_size) + ".bin.gz";
        auto file = gzopen(name.c_str(), "wb4");
        if (!file) { std::fclose(overview); return 0; }
        const auto ok = gzwrite(file, bytes.data(), bytes.size()) == int(bytes.size());
        if (gzclose(file) != Z_OK || !ok) { std::fclose(overview); return 0; }
    }
    return std::fclose(overview) == 0;
}
