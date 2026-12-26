// The first building of the copy that a case can use: rows picks the lines of the copy's list of buildings worth reading, is(building)
// says whether it is one. The copy is read one file after another, and what was read for nothing is let go: all of it at once
// takes hundreds of megabytes.
export async function inCopy(copy, what, rows, is) {
  await copy.loadBuildings();
  const needed = new Set(copy.files.keys());
  for (const [file, list] of Map.groupBy(copy.list.filter(rows), (row) => row.file)) {
    for (const row of list) {
      const building = await copy.building(row);
      if (await is(building)) return building;
    }
    const name = copy.fileNames[file];
    if (!needed.has(name)) copy.files.delete(name);
  }
  throw new Error(`The copy has no ${what}.`);
}
