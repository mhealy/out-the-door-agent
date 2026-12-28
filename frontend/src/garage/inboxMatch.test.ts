import { expect, it } from "vitest";
import { pastedReply } from "./incoming";
import { mentionedReferences } from "./vehicleReference";
import { inboxClues, pendingVehicles } from "./inboxMatch";

it("treats clearly labeled stock and VIN mentions as local clues, without inferring them from prices or dates", () => {
  expect(mentionedReferences("Stock #JH‑101. Stock number JH-101. VIN: 1hgcm82633a004352; STK No. 0021/03")).toEqual([
    "JH-101", "1HGCM82633A004352", "0021/03",
  ]);
  expect(mentionedReferences("STK. # Q-937, now $32,800. Second car stock is PS415.")).toEqual(["Q-937", "PS415"]);
  expect(mentionedReferences("In stock for $29,500. See you at 10:01. VIN available. STK-301. #28832.")).toEqual([]);
  expect(mentionedReferences("In stock. 2027 Honda. VIN $123. Stock #NOTYET. Stock: 1,000.")).toEqual([]);
  expect(mentionedReferences("stock #: Q-937. Another vehicle stock #Q937.")).toEqual(["Q-937", "Q937"]);
  expect(mentionedReferences("STOCK#ABC.223\nVIN: 004352")).toEqual(["ABC.223", "004352"]);
});

it("warns about identical evidence and related replies across mail alternatives without choosing a dealer", () => {
  const a = pastedReply("Same price.");
  const b = { ...pastedReply("Same price."), alternative: "Stock #JH-101. Complete." };
  const c = pastedReply("Correction on stock JH-101.");
  const unrelated = pastedReply("Stock #JH-102. Please call.");
  const all = [a, b, c, unrelated];
  expect(inboxClues(all)).toEqual([
    { repeated: true, shared: [] }, { repeated: true, shared: ["JH-101"] },
    { repeated: false, shared: ["JH-101"] }, { repeated: false, shared: [] },
  ]);
  expect(pendingVehicles([b], ["stock #JH-101", "JH-102", ""])).toEqual(["JH-101"]);
  expect(pendingVehicles([a, c], ["HH-2", ""])).toEqual([]);
  expect(pendingVehicles([c, b], ["JH-101", "JH-101"])).toEqual(["JH-101"]);
  expect(inboxClues([{ ...b, text: b.alternative }])).toEqual([{ repeated: false, shared: [] }]);
});

it("keeps identical offers from separate emails and assistant rows even when headers are omitted", async () => {
  const { inboxFiles, inboxPacket, mergeInbox, draftEmail } = await import("./incoming");
  const file = (data: string) => {
    const bytes = new TextEncoder().encode(data);
    return { size: bytes.length, name: "dealer.eml", arrayBuffer: async () => bytes.buffer };
  };
  const mail = (who: string) => file("From: " + who + "@example.test\r\nSubject: Offer\r\n\r\nCash $27,500.");
  const emails = await inboxFiles([mail("north"), mail("south")]);
  const assistant = inboxPacket(JSON.stringify({ format: "out-the-door-inbox", version: 1, messages: ["Yes", "Yes"] }));
  const all = mergeInbox(emails, assistant);
  expect(all).toHaveLength(4);
  expect(new Set(all.map((row) => row.id)).size).toBe(4);
  expect(mergeInbox(all, [all[0]])).toEqual(all);
  expect(JSON.stringify(all)).not.toMatch(/example.test|north|south/);
  await expect(inboxFiles([file(draftEmail("Is the quote current?"))])).rejects.toThrow(/unsent draft/);
  expect((await inboxFiles([file("X-Unsent: 0\r\n\r\nYes.")]))[0].text).toBe("Yes.");
});
