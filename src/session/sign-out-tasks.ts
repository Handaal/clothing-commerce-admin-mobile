/**
 * Work that must happen while the person is still signed in, just before sign out (for example
 * telling the API to stop sending new-order alerts to this phone). Tasks never block sign out for
 * long and their failures are ignored: the device forgets the session whatever happens.
 */
type Task = () => Promise<unknown>;
const tasks = new Set<Task>();
const TASK_TIMEOUT_MS = 4_000;

export function addSignOutTask(task: Task): () => void {
  tasks.add(task);
  return () => tasks.delete(task);
}

export async function runSignOutTasks(): Promise<void> {
  const pending = [...tasks].map((task) =>
    Promise.race([
      task().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, TASK_TIMEOUT_MS)),
    ]),
  );
  tasks.clear();
  await Promise.all(pending);
}
