set -e
pdflatex -interaction=nonstopmode -halt-on-error main >/tmp/tex1
bibtex main >/tmp/bib
pdflatex -interaction=nonstopmode -halt-on-error main >/tmp/tex2
pdflatex -interaction=nonstopmode -halt-on-error main >/tmp/tex3
