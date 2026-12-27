"""Vector figures. Run in the manuscript directory."""
import matplotlib as mpl, matplotlib.pyplot as plt
import numpy as np
import pandas as pd
mpl.rcParams.update({'font.size':9,'pdf.fonttype':42,'text.color':'#1b3049','axes.edgecolor':'#b7c4cb','axes.labelcolor':'#1b3049','xtick.color':'#1b3049','ytick.color':'#1b3049'})
ink='#1b3049';teal='#006e68';red='#a13e17'
pos={'A':(-1.45,0),'B':(0,0),'C':(1.4,1),'D':(1.4,-1),'E':(2.8,0)}
fig,axs=plt.subplots(1,2,figsize=(7,2.25))
for i,ax in enumerate(axs):
 ax.set(xlim=(-2,3.3),ylim=(-1.7,1.72),aspect='equal')
 ax.axis('off')
 ax.set_title(['(a)  Matched control Q','(b)  Observed timing M'][i],fontweight='bold',fontsize=10)
 weights=[6,6,6,6,6] if not i else [6,9,3,3,9]
 for (a,b),w in zip(['AB','BC','BD','CE','DE'],weights):
  x,y=pos[a];u,v=pos[b];color={6:'#668099',9:teal,3:red}[w]
  ax.plot([x,u],[y,v],lw=.6*w,c=color,zorder=0)
  ax.text((x+u)/2,(y+v)/2,str(w),ha='center',va='center',c=color,bbox=dict(boxstyle='circle,pad=.1',fc='white',ec='none'),fontweight='bold')
 for name,(x,y) in pos.items():
  ax.add_patch(plt.Circle((x,y),.245,color=ink if name in 'AE' else teal if name=='B' else '#e5eef5'))
  ax.text(x,y,name,fontweight='bold',color='white' if name in 'ABE' else ink,ha='center',va='center')
 ax.text(.5,-.05,['A to C = 2     ·     A to D = 2','A to C = 3     ·     A to D = 1'][i],ha='center',transform=ax.transAxes,weight='bold')
fig.subplots_adjust(left=.01,right=.99,bottom=.13,top=.84,wspace=.12)
fig.savefig('toy.pdf',bbox_inches='tight',pad_inches=.03)
d=pd.read_csv('../extension/comparison.csv')
r=d[(d.metric=='AP')&(d.outcome=='first')]
f,ax=plt.subplots(figsize=(3.25,2.05))
for c,l,col in [('H','Endpoint activity',ink),('half','Adjusted by path timing',teal)]:
 ax.plot(r.year,r[c]*100,c=col,label=l,marker='o' if c=='H' else '^',ms=3.5,linewidth=1.1)
ax.set_xticks(r.year,[str(y)[-2:] for y in r.year])
ax.set_xlabel('Forecast origin (1997–2021)',fontsize=8);ax.set_ylabel('MAP (%)',fontsize=8)
ax.tick_params(labelsize=7);ax.spines[['top','right']].set_visible(False)
ax.legend(fontsize=7,frameon=False,loc='lower left')
f.savefig('trend.pdf',bbox_inches='tight',pad_inches=.04)
q=pd.read_csv('../historico/janelas.csv').query("goal=='final'")
a=pd.read_csv('../historico/intervalos.csv').query("goal=='final' and metric=='AP' and reference=='H'").rename(columns={'low':'low','high':'high'})
z=pd.concat([q,a])
fig,ax=plt.subplots(figsize=(3.15,1.6),layout='constrained')
ax.axvline(0,color=ink,lw=.7)
for i,(_,r) in enumerate(z.iterrows()):
 ax.plot([100*r.low,100*r.high],[i,i],c=ink,lw=1)
 ax.scatter(100*r.delta,i,s=24,c=teal if r.delta>0 else red,zorder=3)
ax.set_yticks(range(4),['Jan–Apr','Apr–Jul','Jul–Oct','Jan–Dec'])
ax.set_ylim(3.6,-.7);ax.tick_params(labelsize=8)
ax.set_xlabel('Change in MAP (percentage points)',fontsize=8)
ax.spines[['left','right','top']].set_visible(False)
fig.savefig('windows.pdf',bbox_inches='tight',pad_inches=.03)
