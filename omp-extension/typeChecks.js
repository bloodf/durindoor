/**
 * Local JSON type tags for a copied omp install.
 * The repository helper at src/shared/utils/typeChecks.js is not part of the copy.
 */

const objectToString = Object.prototype.toString;

function tag(value) {
  return objectToString.call(value);
}

function isFunctionTag(value) {
  const seen = tag(value);
  return (
    seen === "[object Function]" ||
    seen === "[object AsyncFunction]" ||
    seen === "[object GeneratorFunction]" ||
    seen === "[object AsyncGeneratorFunction]"
  );
}

/** Primitive string. Boxed String is an object. */
export function isString(value) {
  return tag(value) === "[object String]" && !(value instanceof String);
}

/** Primitive number, including NaN and Infinity. Boxed Number is an object. */
export function isNumber(value) {
  return tag(value) === "[object Number]" && !(value instanceof Number);
}

/** Primitive boolean. Boxed Boolean is an object. */
export function isBoolean(value) {
  return tag(value) === "[object Boolean]" && !(value instanceof Boolean);
}

/** Object tag, including null and arrays, excluding functions. */
export function isObject(value) {
  return value === null || (Object(value) === value && !isFunctionTag(value));
}
