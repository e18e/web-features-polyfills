// fixtures/syntax/source/optional-chaining.js
const cityOf = (user) => {
	var _user$address;
	return (_user$address = user.address) === null || _user$address === void 0 || (_user$address = _user$address.city) === null || _user$address === void 0 ? void 0 : _user$address.toUpperCase();
};
export { cityOf };
