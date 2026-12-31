# What each of the eight runs was told

This is the whole instruction, word for word. Only the folder is left out in front of the file name, and N is the number of the run, 1 to 8.

```text
You play ten different car salespeople who answer a customer's e-mail. Everything is fictional.

Read writer-N.md. Open no other file, run no other command and look nothing up.

For each of the ten mails write the answer that this person would really send, in their own words and habits. Write the way real people write such mails, not the way a model answer would look: people skip a question, use their own names for the lines, group or split amounts, round nothing that is on the worksheet, add a sentence about the car or a next step, make small slips in wording. Do not all write alike.
Rules: the amounts you give must be the ones on the worksheet, and the out-the-door total must appear. State what the salesperson "mentions in their own words" once, in ordinary words. Do not contradict the facts. Do not attach anything: this person types into the mail. No real companies, phone numbers with 555, e-mail addresses ending in .example.
If "Where this person writes" says above the quoted mail: put the text in "top" and leave "inline" empty. If it says they type into the quoted mail: put a short line or nothing in "top", and give "inline" as described in the schema.
Return all ten with their ids.
```

The answers came back with three fields:

- `id`
- `top`: what the person types above the quoted mail; empty if they typed only inside it
- `inline`: only for people who type into the quoted mail: the whole quoted mail with their answers in it. Every line of the customer starts with "> ", their own typed text does not
