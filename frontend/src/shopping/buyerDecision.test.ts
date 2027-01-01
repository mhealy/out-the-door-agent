import { expect, it } from "vitest";
import { decisionRequest } from "./buyerDecision";

const requestsDecision = (text: string) => !!decisionRequest(text);

// The first four are courtesy examples from #88 G34. Exercise both the
// wording alone and an adjacent genuine request that must survive.
const courtesy = [
  "Call or text my cell 602-555-0143 with any questions.",
  "I can confirm the price includes tax, title and license.",
  "We do not require any deposit.",
  "Click here to unsubscribe.",
  "Please click here to opt out.",
  "Call or text me on my cell at (602) 555-0143.",
  "Feel free to text my cell at 602.555.0143!",
  "You can call my direct phone at 602-555-0143.",
  "I’ll send you the address.",
  "I can email you my business card.",
  "We can confirm this total includes taxes, title, and license fees.",
  "I can confirm the price includes tax, title & licence.",
  "We don’t need a deposit.",
  "No deposit required.",
  "A deposit is not required.",
  "We do not require a credit check.",
  "No credit check is required.",
  "No deposit is required.",
  "No credit check required.",
  "We won't need a credit application.",
  "Deposit received $500\nBalance due at delivery $30,000",
  "Deposit received $500\nNo required add-ons.",
  "Deposit paid $500\nNo trade-in required.",
  "Your registration ZIP is confirmed.",
  "No trade-in or financing required.",
];

const personal = [
  "If you would like to go ahead, please reply with the full name that should be on the title and I will get the paperwork ready.",
  "Please give me your legal name.",
  "What name should we put on the title?",
  "Send your pay stubs to hold it.",
  "Could you email me a paystub?",
  "I’ll need your DL.",
  "Can I get your ID?",
  "Please send a photo ID.",
  "Your driver’s license is required.",
  "Text me the front and back of your license.",
  "I need your DOB for the loan.",
  "Please provide\nyour date of birth.",
  "What's a good # to reach you?",
  "Best number to contact you?",
  "Can we have your mobile number?",
  "Please share a photo of your insurance.",
  "We require proof of insurance before delivery.",
  "Please send your bank details.",
  "Can I have your routing number?",
  "I need your full\nname for the registration.",
];

const commitment = [
  "Reply YES to hold the car.",
  "Click here to authorize a credit check.",
  "We need to pull your credit.",
  "A deposit is needed before noon.",
  "A deposit of $500 will hold the car.",
  "A deposit of 500 is required.",
  "A deposit is needed to reserve this car.",
  "Deposit today to reserve this vehicle.",
  "A deposit by card is required for the order.",
  "No deposit is not required.",
  "Please reply with your mobile #.",
  "Is there a number I can call you at?",
  "Can I get your driver’s licence and the best number for you?",
  "Email your driver’s license and proof of insurance.",
  "We'll need your proof of income.",
  "Your phone number is required to proceed.",
  "Please send your ID and also complete the credit app.",
  "Please fill out our credit app.",
  "Please complete our financing application.",
  "Wire the deposit to our office.",
  "Please hold it with a deposit.",
  "Leave a $500.00 deposit.",
  "Please send your Date-of-Birth.",
  "What’s your legal name for title paperwork?",
  "Please e-sign the buyers order.",
  "We require a deposit.",
  "A deposit is required to reserve the car.",
  "Please put down $500.",
  "Send a deposit by wire transfer.",
  "Please complete the finance application.",
  "Please send\n$250 to hold it.",
];

it.each(courtesy)("allows a courtesy sentence · %s", (sentence) => {
  expect(requestsDecision(sentence)).toBe(false);
  expect(requestsDecision("Total $30,500. " + sentence + "\nThanks!")).toBe(false);
});

it.each([...personal, ...commitment])("holds a request even next to a courtesy sentence · %s", (request) => {
  expect(requestsDecision(request)).toBe(true);
  for (const note of courtesy) for (const text of [note + " " + request, request + "\n" + note]) {
    expect(requestsDecision(text), text).toBe(true);
  }
});

it.each([
  "Call or text my cell 602-555-0143 with your date of birth.",
  "Please text my cell at 602-555-0143 with your address.",
  "My number's below, please text yours or send me your ID.",
  "I can send you the address if you share yours.",
  "Confirm tax, title and license with a photo of your ID.",
  "I can confirm the price includes tax, title and license if you upload your license.",
  "We don't require a deposit unless you want us to hold it.",
  "We do not require a deposit\nexcept on a factory order.",
  "No deposit required. But we do need a card to secure it.",
  "No credit check required if you pay a deposit today.",
  "No credit check required\nunless you take this price.",
  "We don't need a deposit, just your legal name.",
  "Click here to unsubscribe and agree to these terms.",
  "Click here to unsubscribe\nClick here to accept.",
  "Don't pay the deposit by card. Send a wire transfer.",
])("a qualification or second request still counts · %s", (request) => {
  expect(requestsDecision(request)).toBe(true);
});
