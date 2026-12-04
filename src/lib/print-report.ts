/** A dedicated document avoids printing navigation, hidden tabs or clipped scroll areas. */
export function printReport(article: HTMLElement, verdict?: Element | null) {
  const frame = document.createElement("iframe");
  document.getElementById("report-print-frame")?.remove();
  frame.id = "report-print-frame";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:1px;height:1px;bottom:0;right:0;border:0";
  document.body.append(frame);
  const doc = frame.contentDocument!,
    win = frame.contentWindow!;
  doc.title = article.querySelector("h2")?.textContent || "Scientific report";
  doc.documentElement.lang = document.documentElement.lang;
  const css = doc.createElement("style");
  css.textContent =
    "@page{size:A4;margin:18mm}body{font:11pt/1.52 Georgia,serif;color:#172b36}h2,h3,h4,summary{break-after:avoid;font-family:Arial,sans-serif}h3{border-bottom:1px solid #96a8ad;padding-bottom:4pt}p{white-space:pre-line;orphans:3;widows:3}a{color:#155064}li{margin-bottom:4pt}svg,button,input,label{display:none}header span{margin-right:4pt}blockquote{border-left:2pt solid #869ea5;padding-left:8pt}";
  doc.head.append(css);
  for (const section of [article, verdict]) {
    if (!section) continue;
    const copy = doc.importNode(section, true);
    copy
      .querySelectorAll("button,input,script,style,[data-print-exclude]")
      .forEach((e) => e.remove());
    copy.querySelectorAll("details").forEach((e) => (e.open = true));
    doc.body.append(copy);
  }
  win.focus();
  win.print();
}
