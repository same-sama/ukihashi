// Project removal only drops room records. Moving a whole project to Trash preserves its Git contents.
export async function removeProjectRooms<T>(
  ids: string[],
  deleteRoom: (id: string, cleanupWorktrees: boolean, cleanupScratch: boolean) => Promise<T>
): Promise<T | null> {
  let result: T | null = null;
  for (const id of ids) result = await deleteRoom(id, false, false);
  return result;
}
