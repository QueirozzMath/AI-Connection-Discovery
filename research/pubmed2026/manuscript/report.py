import pandas as pd,numpy as np
from pathlib import Path
import matplotlib.pyplot as plt
p=Path('../full')
d=pd.read_csv(p/'summary.csv')
diff=pd.read_csv(p/'diff.csv')
c=pd.read_csv(p/'coverage.txt',sep=' ').iloc[0]
q=pd.read_csv(p/'panel.csv')
def out(name,s):Path(name+'.tex').write_text(s+'\n')
out('coverage',f"Of {c.live:,} live PubMed records, {c.mesh:,} articles had descriptor entries. We retained {c.retained:,} records with {c.terms:,} term assignments after exclusions, including removal of {c.late_terms:,} assignments to terms introduced after the assigned year.".replace(',','{,}').replace('}{,} ', '}, ').replace('s{,} ','s, '))
first=d[d.outcome=='first']
r=first.pivot(index='year',columns='model',values='MAP')
def report():
 print(r.round(5).to_string())
 print(first.pivot(index='year',columns='model',values='P20').round(4).to_string())
 print(q.query("metric in ['ra','h','eligible','branches','ra_specific']").round(4).to_string(index=False))
 print(d[d.model=='RA'].groupby('outcome')[['queries','valid','pairs','positives']].sum())
 print(diff.query("metric=='AP' and outcome=='first' and a in ['GBpath','W4'] and b in ['GBbase','Q']").round(6).to_string(index=False))
report()
cols=['RA','H','W0','Q','W4','GBpath']
table='\n'.join([r'\begin{tabular}{lrrrrrr}\toprule','Cut & '+' & '.join(cols)+r'\\\midrule',*[str(t)+' & '+' & '.join('---' if pd.isna(v) else f'{v:.4f}' for v in row)+r'\\' for t,row in r[cols].iterrows()],r'\bottomrule\end{tabular}'])
out('table',r'''\begin{table}[t]
\caption{Mean average precision by origin for first co-indexing. The boosted model requires a preceding cohort.}
\centering\resizebox{\columnwidth}{!}{%'''+ '\n'+table+r''' }
\label{tab:first}
\end{table}''')
fig,axes=plt.subplots(1,2,figsize=(7,2.8),layout='constrained')
for ax,oc,label in zip(axes,['first','repeat'],['First co-indexing','Two distinct years']):
 for (a,b),color,dy in zip([('W4','Q'),('H','RA'),('GBpath','GBbase')],['#006D77','#C45527','#4F4588'],[-.22,0,.22]):
  z=diff[(diff.outcome==oc)&(diff.metric=='AP')&(diff.a==a)&(diff.b==b)]
  ax.errorbar(z.delta*100,np.arange(7)[-len(z):]+dy,xerr=[(z.delta-z.lo)*100,(z.hi-z.delta)*100],fmt='o',markersize=3,capsize=1.5,color=color,label={'W4':'W4 − Q','H':'H − RA','GBpath':'GB with − without W4'}[a])
 ax.axvline(0,color='#899699',lw=.7)
 ax.set_yticks(range(7),r.index)
 ax.invert_yaxis()
 ax.set_title(label,fontsize=10)
 ax.set_xlabel('Difference in MAP (percentage points)',fontsize=8)
 ax.spines[['right','top','left']].set_visible(False)
 ax.tick_params(labelsize=8)
axes[0].legend(fontsize=8,loc='lower left',bbox_to_anchor=(0.0,1.13),ncol=3,frameon=False)
fig.savefig('effect.pdf')
