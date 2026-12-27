import numpy as np,pandas as pd
df=pd.read_csv('queries.csv')
ref=pd.read_csv('../full/queries2021.csv')
ref.outcome=ref.outcome.map({'first':2,'repeat':3})
key=['anchor','outcome','model']
join=df.merge(ref,on=key,validate='one_to_one')
assert len(join)==len(df)*3//5
for k in ['n','positives','AP','P20','hits100']:
 np.testing.assert_allclose(join[k+'_x'],join[k+'_y'],equal_nan=True)
bank=df.query('model=="EdgeBank" and positives>0')
np.testing.assert_allclose(bank.AP,bank.positives/bank.n)
print(len(join),'reference rows verified')
