export class Counter {
  #count = 0;

  get() {
    return this.#count;
  }

  set(count) {
    this.#count = count;
  }
}
