// One traversal of every two-step walk per source, including singleton arms in RA.
#include <algorithm>
#include <cmath>
extern "C" void score(int n, const int* queries, const int* ptr, const int* idx,
                      const int* count, const int* freq, int width,
                      double* ra, double* weighted, int* strict) {
    #pragma omp parallel for schedule(dynamic)
    for(int i=0;i<n;++i) {
        int a=queries[i], off=i*width;
        for(int j=ptr[a];j<ptr[a+1];++j) {
            int b=idx[j];
            double inv=1.0/(ptr[b+1]-ptr[b]);
            double left=std::sqrt(double(count[j]))/freq[b];
            for(int k=ptr[b];k<ptr[b+1];++k) {
                int t=off+idx[k];
                ra[t]+=inv;
                if(count[j]>=2 && count[k]>=2) {
                    weighted[t]+=left*std::sqrt(double(count[k]));
                    ++strict[t];
                }
            }
        }
    }
}
