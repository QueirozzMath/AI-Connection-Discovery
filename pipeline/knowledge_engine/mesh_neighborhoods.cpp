#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <queue>
#include <utility>
#include <vector>

namespace {
std::size_t pair_index(std::size_t a, std::size_t b) {
    return b * (b - 1) / 2 + a;
}
}  // namespace

extern "C" void count_mesh_pairs(int size, const int16_t* years, const int32_t* offsets,
                                 const uint32_t* terms, const int32_t* ranks, int rank_count,
                                 uint32_t* weights, uint32_t* frequencies) {
    std::vector<int> selected;
    selected.reserve(32);
    for (int row = 0; row < size; ++row) {
        if (years[row] == 0) continue;
        selected.clear();
        for (int ix = offsets[row]; ix < offsets[row + 1]; ++ix) {
            auto term = terms[ix];
            if (term >= static_cast<unsigned>(rank_count) || ranks[term] < 0) continue;
            const int rank = ranks[term];
            selected.push_back(rank);
            ++frequencies[rank];
        }
        // Projection rows contain distinct descriptor IDs in numeric order.
        for (std::size_t j = 1; j < selected.size(); ++j) {
            const auto base = pair_index(0, selected[j]);
            for (std::size_t i = 0; i < j; ++i)
                __atomic_fetch_add(weights + base + selected[i], 1, __ATOMIC_RELAXED);
        }
    }
}

extern "C" void top_mesh_pairs(int first, int last, int size, int limit, const uint32_t* weights,
                               uint32_t* degrees, uint32_t* neighbor_ids, uint32_t* counts) {
    using Candidate = std::pair<uint32_t, int>;
    for (int focus = first; focus < last; ++focus) {
        std::priority_queue<Candidate, std::vector<Candidate>, std::greater<Candidate>> top;
        uint32_t degree = 0;
        for (int other = 0; other < size; ++other) {
            if (other == focus) continue;
            const auto count = weights[pair_index(std::min(focus, other), std::max(focus, other))];
            if (!count) continue;
            ++degree;
            const Candidate candidate{count, -other};
            if (top.size() == static_cast<unsigned>(limit)) {
                if (candidate <= top.top()) continue;
                top.pop();
            }
            top.push(candidate);
        }
        degrees[focus] = degree;
        auto pos = static_cast<std::size_t>(focus) * limit + top.size();
        while (!top.empty()) {
            const auto [count, other] = top.top();
            --pos;
            neighbor_ids[pos] = -other;
            counts[pos] = count;
            top.pop();
        }
    }
}
