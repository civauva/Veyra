-- Numbers in log queries (ADR 0060). Attribute values are stored as text, so a comparison such as Elapsed>2000 reads
-- each value as a number first. This function answers NULL for text that is not a number, so a stray value never
-- fails a search, a count, or the index of an indexed property that is built on it.
--
-- It must read exactly what Veyra.Core.LogQueries.LogQueryNumbers reads, so a search, Live, and an alert agree: the
-- same pattern, at most 32 characters, and an exponent of at most two digits, which keeps every value finite. It is
-- part of index keys (section 4 of the ADR), so it must never change what it returns; a different function needs a new
-- index and a new ADR.
CREATE FUNCTION storage.as_number(value text) RETURNS double precision
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
    SELECT CASE
        WHEN length(value) <= 32 AND value ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]{1,2})?$'
            THEN value::double precision
    END
$$;
