DROP INDEX "document_versions_document_id_created_at_idx";--> statement-breakpoint
CREATE INDEX "document_versions_document_id_created_at_idx" ON "document_versions" USING btree ("document_id","created_at","id");
