export class Counter {
  #add(n) {
    return n + 1;
  }

  add(n) {
    return this.#add(n);
  }
}
