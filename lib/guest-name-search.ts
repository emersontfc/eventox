const collator = new Intl.Collator('pt', { sensitivity: 'base' });

function words(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt').match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function rankGuestNames<T extends { name: string }>(guests: T[], query: string): T[] {
  const tokens = words(query);
  const fullQuery = tokens.join(' ');
  return guests.flatMap(guest => {
    const stored = words(guest.name);
    const fullName = stored.join(' ');
    if (!tokens.length) return [{ guest, score: 0 }];
    if (fullName === fullQuery) return [{ guest, score: 0 }];
    if (fullName.startsWith(fullQuery)) return [{ guest, score: 1 }];
    const matches = tokens.map(token => stored.findIndex(word => word.startsWith(token)));
    if (matches.every(position => position >= 0)) return [{ guest, score: 2 }];
    if (tokens.every(token => stored.some(word => word.includes(token)))) return [{ guest, score: 3 }];
    return [];
  }).sort((a, b) => a.score - b.score || collator.compare(a.guest.name, b.guest.name))
    .map(({ guest }) => guest);
}
