import { afterEach, expect, it, vi } from "vitest";
import { openInvitation, localApp } from "./assistantTransfer";

const origin = "http://127.0.0.1:5173";
const ticket = { sender: "x".repeat(24), receiver: "r".repeat(43), seconds: 300 };
const packet = { format: "out-the-door-inbox", version: 1, messages: ["Offer A", "Offer B"] };
const json = (value: unknown) => Response.json(value);

afterEach(() => vi.unstubAllGlobals());

it("permits an explicit loopback development origin only", () => {
  expect(localApp(origin)).toBe(true);
  expect(localApp("http://localhost:45231")).toBe(true);
  for (const web of ["file://", "https://app.example", origin + ".invalid", "http://192.168.1.23:5173",
    "http://localhost", "http://localhost:80", "http://127.0.0.1:8189", "http://127.0.0.1:70000"]) {
    expect(localApp(web)).toBe(false);
  }
});

it("keeps the receipt out of the invitation, requests, addresses and browser history except in the private POST body", async () => {
  const send = vi.fn().mockResolvedValueOnce(json(ticket)).mockResolvedValueOnce(json({status:"waiting"}))
    .mockResolvedValueOnce(json({status:"ready", update:packet})).mockResolvedValueOnce(new Response(null, {status:204}));
  vi.stubGlobal("fetch", send);
  const link = await openInvitation(origin);
  expect(JSON.stringify(link)).not.toContain(ticket.receiver);
  expect(link.prompt).toContain(ticket.sender);
  expect(await link.collect()).toBeNull();
  expect((await link.collect())?.map((m) => m.text)).toEqual(packet.messages);
  await link.close();
  await link.close();
  expect(send).toHaveBeenCalledTimes(4);
  for (const [url, init] of send.mock.calls) {
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:8189\/handoff\/(open|collect|close)$/);
    expect(init).toMatchObject({ method:"POST", credentials:"omit", cache:"no-store", redirect:"error", referrerPolicy:"no-referrer" });
    expect(JSON.parse(init.body)).toEqual(url.endsWith("/open") ? {} : {receiver:ticket.receiver});
  }
});

it("revalidates each transferred batch, including extra keys and expired invitations", async () => {
  const send = vi.fn().mockResolvedValueOnce(json(ticket))
    .mockResolvedValueOnce(json({status:"ready", update:{...packet, reviewed:true}}))
    .mockResolvedValueOnce(new Response(null, {status:410}));
  vi.stubGlobal("fetch", send);
  await expect(openInvitation("https://example.org")).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  const link = await openInvitation(origin);
  await expect(link.collect()).rejects.toThrow(/inbox|update/i);
  await expect(link.collect()).rejects.toThrow(/closed|expired/i);
});
