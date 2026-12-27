-- Keep the parent and all direct and composite foreign keys in a single
-- statement. PostgreSQL checks NO ACTION references at statement end.
WITH repaired AS (
    UPDATE organizations SET id = uuidv7()
    WHERE id = '00000000-0000-0000-0000-000000000000'
    RETURNING id
), members AS (
    UPDATE organization_members SET organization_id = repaired.id FROM repaired
    WHERE organization_id = '00000000-0000-0000-0000-000000000000'
), invitations AS (
    UPDATE organization_invitations SET organization_id = repaired.id FROM repaired
    WHERE organization_id = '00000000-0000-0000-0000-000000000000'
), spaces AS (
    UPDATE workspaces SET organization_id = repaired.id FROM repaired
    WHERE organization_id = '00000000-0000-0000-0000-000000000000'
), space_members AS (
    UPDATE workspace_members SET organization_id = repaired.id FROM repaired
    WHERE organization_id = '00000000-0000-0000-0000-000000000000'
), accounts AS (
    UPDATE storage_accounts SET organization_id = repaired.id FROM repaired
    WHERE organization_id = '00000000-0000-0000-0000-000000000000'
), credentials AS (
    UPDATE s3_credentials SET organization_id = repaired.id FROM repaired
    WHERE organization_id = '00000000-0000-0000-0000-000000000000'
)
UPDATE s3_buckets SET organization_id = repaired.id FROM repaired
WHERE organization_id = '00000000-0000-0000-0000-000000000000';
