// fixtures/syntax/source/nullish-coalescing.js
const nameOf = (user) => {
	var _user$name;
	return (_user$name = user.name) !== null && _user$name !== void 0 ? _user$name : "anonymous";
};
export { nameOf };
