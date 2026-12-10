// Restrictions are evaluated on each request: expiry/revocation needs no timer or destructive flag reset.
export const sanctionSQL=(alias,types,column='id')=>`NOT EXISTS(SELECT 1 FROM ra_mod_cases mc
 WHERE mc.subject_user_id=${alias}.${column} AND mc.scope='archive' AND mc.status='active'
 AND mc.type IN (${types.map(t=>"'"+t+"'").join(',')})
 AND (mc.expires_at IS NULL OR mc.expires_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)))`;
export const accountAccessSQL=(alias,column='id')=>sanctionSQL(alias,['account-suspension','account-ban'],column);
export const leaveSQL=(alias,column='id')=>`NOT EXISTS(SELECT 1 FROM ra_staff_leave lv WHERE lv.user_id=${alias}.${column}
 AND lv.status='approved' AND lv.kind<>'reduced'
 AND lv.starts_at<=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)
 AND lv.ends_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER))`;
