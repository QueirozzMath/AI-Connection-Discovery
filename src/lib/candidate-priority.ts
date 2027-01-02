import methods from "./method-ids.json" with { type: "json" };
const tools = new Set(methods);
export function methodCount(ids: string[]) {
  return ids.filter((id) => tools.has(id)).length;
}
export function pathFactor(ids: string[], weights: number[]) {
  const balance = Math.min(...weights) / Math.max(1, ...weights);
  return (0.7 + 0.3 * Math.sqrt(balance)) * Math.pow(0.35, methodCount(ids));
}
export function orderFrontier(ranks: number[], id: (rank: number) => string) {
  return ranks.slice().sort((x, y) => Number(tools.has(id(x))) - Number(tools.has(id(y))));
}
