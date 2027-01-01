// Revalidate every audience, including saved audiences and service-role senders.
export async function activeRecipientIds(
  admin: { from: (table: string) => any }, ids: string[],
): Promise<string[]> {
  const unique = [...new Set(ids)];
  const active = new Set<string>();
  for (let offset = 0; offset < unique.length; offset += 200) {
    const { data, error } = await admin.from("profiles").select("id")
      .in("id", unique.slice(offset, offset + 200));
    if (error) throw error;
    for (const row of data ?? []) active.add(row.id);
  }
  return unique.filter(id => active.has(id));
}