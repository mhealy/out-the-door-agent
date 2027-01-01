import { z } from "zod/mini";
import { searchSchema, type Search } from "./api";

export const searchKey = "otd:vehicle-searches";
const saved = z.object({ id: z.uuid(), name: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)), search: searchSchema });
const document = z.object({ version: z.literal(1), items: z.array(saved).check(z.maxLength(10)) });
export type SavedSearch = z.infer<typeof saved>;

export function readSaved() {
  const text = localStorage.getItem(searchKey);
  return text === null ? [] : document.parse(JSON.parse(text)).items;
}

export function saveSearch(name: string, search: Search) {
  const item = saved.parse({ id: crypto.randomUUID(), name, search });
  // Keep only reviewed filters. Never cache results, raw queries or permission
  // to contact a third party. Each external lookup needs a fresh click.
  localStorage.setItem(searchKey, JSON.stringify(document.parse({ version: 1, items: [item, ...readSaved()] })));
  return item;
}

export function removeSearch(id: string) {
  const items = readSaved().filter((item) => item.id !== id);
  if (items.length) localStorage.setItem(searchKey, JSON.stringify({ version: 1, items }));
  else localStorage.removeItem(searchKey);
  return items;
}
