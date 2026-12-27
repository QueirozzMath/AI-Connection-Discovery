from pathlib import Path
import zipfile,csv
def table(file):
    with open(file) as f:return list(csv.DictReader(f))
with open('janelas.csv','w') as out:
    w=csv.writer(out)
    w.writerow(('start','end','goal','n','positives','queries','MAP_H','MAP_Residual','delta','low','high','hits100_delta','hits100_low','hits100_high'))
    for orig,end in [(1334,1430),(1430,1557),(1557,1702)]:
        if not Path(str(orig)+'/intervalos.csv').exists():continue
        for goal in ['final','new2026']:
            d={r['model']:r for r in table(str(orig)+'/resultados.csv') if r['goal']==goal}
            diff={r['metric']:r for r in table(str(orig)+'/intervalos.csv') if r['goal']==goal and r['reference']=='H'}
            r=d['Residual']
            w.writerow([orig,end,goal,r['N'],r['positives'],r['queries'],d['H']['MAP'],r['MAP']]+[diff[x][k] for x in ['AP','hits100'] for k in ['delta','low','high']])
with zipfile.ZipFile('replicacao.zip','w',zipfile.ZIP_DEFLATED) as z:
    for folder in ('.','1334','1430','1557','1702'):
        for path in sorted(Path(folder).iterdir()):
            if path.is_file() and not path.is_symlink() and path.suffix in {'.tsv','.cpp','.py','.md','.sh','.txt','.csv'}:
                z.write(path)
