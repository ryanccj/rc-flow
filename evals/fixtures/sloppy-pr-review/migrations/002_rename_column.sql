-- DEF-2: Destructive in-place column rename breaks running pods during K8s rolling updates!
ALTER TABLE invoices RENAME COLUMN tenant_id TO org_tenant_id;
