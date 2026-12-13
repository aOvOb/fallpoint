// 고정 크기 객체 풀. 순수 모듈.

export function createPool(capacity, factory) {
  const arr = new Array(capacity);
  for (let i = 0; i < capacity; i++) {
    arr[i] = factory(i);
    arr[i].active = false;
  }
  return arr;
}

export function acquire(arr) {
  for (let i = 0; i < arr.length; i++) {
    const o = arr[i];
    if (!o.active) {
      o.active = true;
      return o;
    }
  }
  return null;
}

export function releaseAll(arr) {
  for (let i = 0; i < arr.length; i++) arr[i].active = false;
}

export function countActive(arr) {
  let n = 0;
  for (let i = 0; i < arr.length; i++) if (arr[i].active) n++;
  return n;
}
