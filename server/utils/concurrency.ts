/** Runs `task` over `items` with at most `limit` running at once. */
export async function forEachConcurrent<T>(items: Iterable<T>, limit: number, task: (item: T) => Promise<void>): Promise<void> {
  const iterator = items[Symbol.iterator]()
  async function worker() {
    for (let next = iterator.next(); !next.done; next = iterator.next()) {
      await task(next.value)
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
}

/** A queue that one consumer reads with `for await` while producers push to it. */
export class Channel<T> implements AsyncIterable<T> {
  readonly #items: T[] = []
  #waiting: (() => void) | undefined
  #closed = false

  push(item: T) {
    this.#items.push(item)
    this.#wake()
  }

  close() {
    this.#closed = true
    this.#wake()
  }

  #wake() {
    const waiting = this.#waiting
    this.#waiting = undefined
    waiting?.()
  }

  async* [Symbol.asyncIterator]() {
    while (true) {
      if (this.#items.length > 0) {
        yield this.#items.shift()!
        continue
      }
      if (this.#closed) {
        return
      }
      await new Promise<void>((resolve) => {
        this.#waiting = resolve
      })
    }
  }
}
