export class Counter {
  static #start = 0;

  static is(counter) {
    return counter.#start === 0;
  }
}
