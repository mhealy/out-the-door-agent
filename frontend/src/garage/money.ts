const usd = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const exact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(value: string | number | null | undefined, cents = false) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  return (cents || !Number.isInteger(number) ? exact : usd).format(number);
}

export function cents(amount: string) {
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole + fraction.padEnd(2, "0"));
}
