import csv,numpy as np
annual=list(csv.DictReader(open('anchors.csv')))
quarter=list(csv.DictReader(open('1334/anchors.csv')))
keys={r['anchor'] for r in quarter}
same=[r for r in annual if r['anchor'] in keys]
assert len(same)==128*14
with open('mesmas_consultas.csv','w') as out:
    writer=csv.writer(out)
    writer.writerow('goal queries MAP_H MAP_Residual delta low high'.split())
    for lab in ('final','new2026'):
        x=[[float(r['AP']) if r['AP'] else np.nan for r in same if r['model']==kind and r['goal']==lab] for kind in ['H','Residual']]
        d=np.array(x[1])-x[0];d=d[np.isfinite(d)]
        writer.writerow([lab,len(d),*np.nanmean(x,axis=1),d.mean(),*np.quantile(np.random.default_rng(2841).choice(d,size=(5000,len(d))).mean(axis=1),[.025,.975])])
