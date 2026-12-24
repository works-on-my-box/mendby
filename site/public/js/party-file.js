// A partner's party file, on its own site: the public keys its server signs its answers with. A read
// that failed on the way (the connection lost, no answer in time, a status that is not 2xx) is tried
// once more, and only once, so that one lost request does not refuse a good answer. A file that came
// is not read again, whatever is in it: what the keys are worth is for the checks of the signatures.
const FIRST_MS = 4_000;
const SECOND_MS = 10_000;

async function read(page, ms) {
  const response = await fetch(new URL(".well-known/accord-party.json", page), { cache: "no-store", signal: AbortSignal.timeout?.(ms) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

// page: the address of the partner's site. The keys in its file, an empty list when it names none;
// rejects when the file could not be read.
export async function partyKeys(page) {
  const { keys } = JSON.parse(await read(page, FIRST_MS).catch(() => read(page, SECOND_MS)));
  return Array.isArray(keys) ? keys : [];
}
