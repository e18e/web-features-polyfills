// fixtures/syntax/source/nullish-coalescing.js
var nameOf = (user) => {
  var _a;
  return (_a = user.name) != null ? _a : "anonymous";
};
export {
  nameOf
};
