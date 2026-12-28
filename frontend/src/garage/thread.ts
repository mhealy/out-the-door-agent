// Local editing aid only. The service independently checks saved or imported
// quotes. Don't offer an old block as an alternative to a rejection at the top.
const history = /^[ \t]*(?:-{2,}[ \t]*(?:original|forwarded) message[ \t]*-{2,}|on [^\r\n]{1,180} wrote:|your (?:message|offer):|from: [^\r\n]{0,140}@[^\r\n]{1,75}|>+[ \t]*[^\r\n])/im;

// null means no thread marker. An empty string means there is no unquoted
// reply above the marker. Only the buyer can tell who wrote the latest reply.
export function replyAtTop(text: string): string | null {
  const boundary = history.exec(text);
  return boundary ? text.slice(0, boundary.index).trim() : null;
}
