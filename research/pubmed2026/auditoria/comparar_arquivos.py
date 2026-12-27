"""Check data/NNNN from a finished ingestion against the independent audit."""
from pathlib import Path
import json
from verifica_xml import digest
failed=False
for report in ('verificacao.json','atualizacoes.json'):
    path=Path(__file__).with_name(report)
    if not path.exists():
        continue
    info=json.loads(path.read_text())
    for name,expected in info['sha256'].items():
        good=digest(Path('full')/name)==expected
        print(name,'OK' if good else 'CHANGED')
        failed|=not good
    for key,row in info['batches'].items():
        f=Path('full/data')/key.zfill(4)
        if not f.exists():
            print(f,'PENDING')
            failed=True
            continue
        good=digest(f)==row['binary_sha256']
        print(f,'OK' if good else 'MISMATCH')
        failed|=not good
raise SystemExit(int(failed))
