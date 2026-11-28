/** Bound caller waits; late persistence completion never authorizes dispatch. */
export async function withinDeadline(operation, milliseconds = 10000) {
  let timer;
  try {
    return await Promise.race([Promise.resolve().then(operation), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Check-in unavailable")), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}
