// Dense accumulation restricted to the concepts displayed in the graph.
// Build with: c++ -O3 -shared -fPIC compact_pairs.cpp -o compact_pairs.so
#include <cstdint>
#include <vector>

extern "C" void count_pairs(
    int records, int nodes, const int32_t* offsets, const uint32_t* concepts,
    const uint8_t* eligible, const int32_t* lookup, uint32_t lookup_size,
    uint32_t* weights, uint32_t* evidence
) {
    std::vector<int> selected;
    for (int row = 0; row < records; ++row) {
        selected.clear();
        for (int i = offsets[row]; i < offsets[row + 1]; ++i) {
            const auto concept = concepts[i];
            if (concept < lookup_size && lookup[concept] >= 0)
                selected.push_back(lookup[concept]);
        }
        for (std::size_t i = 0; i < selected.size(); ++i) {
            auto base = selected[i] * nodes;
            for (std::size_t j = i + 1; j < selected.size(); ++j) {
                const auto position = base + selected[j];
                ++weights[position];
                evidence[position] += eligible[row];
            }
        }
    }
}

extern "C" bool count_nodes(
    int records, const int32_t* offsets, const uint32_t* concepts, const uint32_t* pmids,
    const uint8_t* eligible, uint32_t capacity, uint32_t* weights,
    uint32_t* evidence, uint32_t* examples
) {
    for (int row = 0; row < records; ++row) {
        const auto pmid = pmids[row];
        for (int i = offsets[row]; i < offsets[row + 1]; ++i) {
            const auto concept = concepts[i];
            if (concept >= capacity) return false;
            ++weights[concept];
            evidence[concept] += eligible[row];
            auto* top = examples + concept * 3;
            if (pmid > top[0]) {
                top[2] = top[1]; top[1] = top[0]; top[0] = pmid;
            } else if (pmid > top[1]) {
                top[2] = top[1]; top[1] = pmid;
            } else if (pmid > top[2]) {
                top[2] = pmid;
            }
        }
    }
    return true;
}

// Aggregate every decade and the full interval during the same physical scan.
extern "C" void atlas_scan(
    int records, int base_year, int concept_capacity, int node_limit, const int16_t* years,
    const int32_t* offsets, const uint32_t* concepts, const uint32_t* pmids,
    const uint8_t* eligible, const int32_t* lookup, uint32_t* weights,
    uint32_t* evidence, uint64_t* examples, uint64_t* summary
) {
    std::vector<int> selected;
    for (int row = 0; row < records; ++row) {
        const int year = years[row];
        if (year < base_year) continue;
        const int decade = 1 + (year - base_year) / 10;
        const int scopes[] = {0, decade};
        const int lo = offsets[row], hi = offsets[row + 1];
        const unsigned n = hi - lo;
        for (int scope : scopes) {
            if (!lookup) {
                uint64_t* stats = summary + scope * 4;
                ++stats[0];
                stats[1] += eligible[row];
                stats[2] += n;
                stats[3] += n * (n - 1ull) / 2;
                const int base = scope * concept_capacity;
                const uint64_t example = (uint64_t(pmids[row]) << 16) | unsigned(year);
                for (int index = lo; index < hi; ++index) {
                    const auto i = base + concepts[index];
                    ++weights[i];
                    evidence[i] += eligible[row];
                    auto* top = examples + i * 3;
                    if (example > top[0]) {
                        top[2] = top[1]; top[1] = top[0]; top[0] = example;
                    } else if (example > top[1]) {
                        top[2] = top[1]; top[1] = example;
                    } else if (example > top[2]) {
                        top[2] = example;
                    }
                }
            } else {
                selected.clear();
                const auto* ranks = lookup + scope * concept_capacity;
                for (int index = lo; index < hi; ++index) {
                    auto rank = ranks[concepts[index]];
                    if (rank >= 0) selected.push_back(rank);
                }
                const int base = scope * node_limit * node_limit;
                for (std::size_t i = 0; i < selected.size(); ++i) {
                    const int start = base + selected[i] * node_limit;
                    for (std::size_t j = i + 1; j < selected.size(); ++j) {
                        auto edge = start + selected[j];
                        ++weights[edge];
                        evidence[edge] += eligible[row];
                    }
                }
            }
        }
    }
}
