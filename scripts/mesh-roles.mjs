import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const { descriptors } = JSON.parse(gunzipSync(readFileSync("public/data/mesh-vocabulary.json.gz")));
const ids = descriptors
  .filter(
    ([, name, trees]) =>
      /^(Surveys and Questionnaires|Data Collection|Interviews as Topic|Case Reports|Research Design|Models, Statistical)$/i.test(
        name,
      ) ||
      (trees.some((t) => /^(E01|E05|E07|L01)(\.|$)/.test(t)) &&
        !trees.some((t) => /^(A|B|C|D|G|E02|E03|E04)/.test(t))),
  )
  .map(([id]) => id)
  .sort();
writeFileSync("src/lib/method-ids.json", JSON.stringify(ids) + "\n");
