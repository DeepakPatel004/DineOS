/**
 * Validates req.body, req.params, and/or req.query using Zod schemas.
 * Stores parsed values back onto req.validated and mutates req.body/params/query safely.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    try {
      const validated = {};

      if (schemas.params) {
        validated.params = schemas.params.parse(req.params);
        req.params = validated.params;
      }

      if (schemas.query) {
        validated.query = schemas.query.parse(req.query);
        req.query = validated.query;
      }

      if (schemas.body) {
        validated.body = schemas.body.parse(req.body);
        req.body = validated.body;
      }

      req.validated = validated;
      next();
    } catch (err) {
      next(err);
    }
  };
}
