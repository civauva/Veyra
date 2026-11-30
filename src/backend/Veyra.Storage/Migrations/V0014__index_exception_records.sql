-- Issues (VEY-98, ADR 0036) read the records that carry an exception, by their storage ID after a bookmark. The ID is
-- one identity for every partition, given in the order records are stored, so the newest records always have the
-- highest IDs. This partial index holds only the records with an exception, so the read touches nothing else. Like the
-- other indexes of log_record, it is made on the parent, so every day has it.
CREATE INDEX log_record_exceptions ON storage.log_record (id) WHERE attributes @? '$."exception.type"';
