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
