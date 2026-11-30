/* Turns the flat rows of p_customer_profile_360_view into one customer profile.
   The Motor and Medgo datasets repeat a customer on many rows (policy x discount x endorsement x member x payment), so everything is grouped by key.
   Every column is kept in `raw`, so nothing from the API is dropped. */
(function () {
  const CFG = () => window.AGENT360, F = () => CFG().fields, R = () => CFG().rules;
  const isNull = v => v === null || v === undefined || v === "" || v === "<null>";
  const PREFIX = {
    customer: ["psn_", "cli_", "beneficiary_id"],
    motor: ["plcmt_", "plcrm_", "pth_", "vhc_", "plcd_", "psts_", "vhcp_"],
    adjustment: ["pdsc_"],
    motorEnd: ["end_mot_"],
    motorLog: ["motor_logs_"],
    medgo: ["plc_mdg_"],
    medgoEnd: ["end_mdg_"],
    member: ["mem_"],
    payment: ["arx_"]
  };
  const cols = kind => window.ALL_COLUMNS.filter(c => PREFIX[kind].some(p => c.startsWith(p)));
  const hasCol = names => [].concat(names).some(n => window.ALL_COLUMNS.includes(n));
  const str = v => String(v);
  const day = v => { if (isNull(v)) return null; const d = new Date(String(v).replace(" ", "T")); return isNaN(d) ? null : d; };

  /* First non-null value of each column across the rows of one entity. */
  function merge(kind, rows) {
    const out = {};
    cols(kind).forEach(c => { const hit = rows.find(r => !isNull(r[c])); out[c] = hit ? hit[c] : null; });
    return out;
  }
  /* "A|B" means the MDM view joined more than one person to this ID. */
  const parts = v => isNull(v) ? [] : str(v).split("|").map(x => x.trim()).filter(Boolean);
  const collapse = v => { const u = [...new Set(parts(v))]; return u.length ? u.join(" / ") : null; };

  /* Active when today is between start and end date (both days included). Missing dates give "Unknown". */
  function dateState(from, to) {
    const a = day(from), b = day(to);
    if (!a || !b) return { active:false, unknown:true, label:"Status unknown: start or end date is Null" };
    const t = new Date(); t.setHours(0, 0, 0, 0);
    if (t < a) return { active:false, unknown:false, label:"Inactive: Not started yet" };
    if (t > b) return { active:false, unknown:false, label:"Inactive: Expired" };
    return { active:true, unknown:false, label:"Active" };
  }

  function groupBy(rows, keyFn, build) {
    const map = new Map();
    rows.forEach(r => { const k = keyFn(r); if (isNull(k)) return; const key = str(k); if (!map.has(key)) map.set(key, []); map.get(key).push(r); });
    return [...map.entries()].map(([k, rs]) => build(k, rs));
  }

  function build(rows, searched) {
    const f = F(), mf = f.motor, gf = f.medgo, L = CFG().exceptionLog;
    const customer = merge("customer", rows);
    const pickRows = names => { for (const n of [].concat(names)) { const hit = rows.find(r => !isNull(r[n])); if (hit) return hit[n]; } return null; };

    /* Motor policies. Discounts, vehicle and plate sit on the same rows as the policy. Endorsements link by quotation number. */
    const motor = groupBy(rows, r => r[mf.key], (key, rs) => {
      const raw = merge("motor", rs), q = raw[mf.quotation];
      const adjustments = groupBy(rs, r => r.pdsc_decisionid, (k, x) => merge("adjustment", x));
      const endRows = isNull(q) ? rs : rows.filter(r => str(r[mf.endorsementQuotation]) === str(q));
      const endorsements = groupBy(endRows, r => isNull(r[mf.endorsementKey]) ? null : str(q ?? key) + "|" + r[mf.endorsementKey], (k, x) => ({ key:str(x[0][mf.endorsementKey]), raw:merge("motorEnd", x) }));
      /* Exception log entries of this policy (motor_logs_*) */
      const logRows = rows.filter(r => str(r[L.policy]) === key && (!isNull(r[L.status]) || !isNull(r[L.message])));
      const exceptions = groupBy(logRows, r => [r[L.policy], r[L.endorsement], r[L.status], r[L.message]].join("|"), (k, x) => {
        const e = merge("motorLog", x);
        return { line:"Motor", key:k, policy:key, endorsement:e[L.endorsement], raw:e, date:e[L.date], message:e[L.message], status:e[L.status] };
      });
      return { line:"Motor", key, raw, adjustments, endorsements, exceptions, payments:[], state:dateState(raw[mf.from], raw[mf.to]) };
    });

    /* Medgo policies, with their members (linked by quotation number) */
    const medgo = groupBy(rows, r => r[gf.key], (key, rs) => {
      const raw = merge("medgo", rs);
      const endorsements = groupBy(rs.filter(r => str(r[gf.endorsementPolicy] ?? key) === key), r => r[gf.endorsementKey], (k, x) => ({ key:k, raw:merge("medgoEnd", x) }));
      return { line:"Medgo", key, raw, endorsements, members:[], payments:[], state:dateState(raw[gf.from], raw[gf.to]) };
    });
    const medgoByQuotation = new Map(medgo.filter(p => !isNull(p.raw[gf.quotation])).map(p => [str(p.raw[gf.quotation]), p]));
    const seenMember = new Set();
    rows.forEach(r => {
      const code = r[f.member.key]; if (isNull(code)) return;
      const q = r[f.member.quotation];
      const owner = (!isNull(q) && medgoByQuotation.get(str(q))) || medgo.find(p => !isNull(r[gf.key]) && p.key === str(r[gf.key]));
      const id = str(code) + "|" + str(q);
      if (!owner || seenMember.has(id)) return;
      seenMember.add(id);
      owner.members.push({ key:str(code), raw:merge("member", rows.filter(x => str(x[f.member.key]) === str(code) && str(x[f.member.quotation]) === str(q))) });
    });

    /* Payments, linked by policy number */
    const all = [...motor, ...medgo], seenPay = new Set();
    rows.forEach(r => {
      const k = r[f.payment.key]; if (isNull(k)) return;
      const pol = all.find(p => !isNull(r[f.payment.policy]) && p.key === str(r[f.payment.policy]));
      const id = str(k) + "|" + str(r[f.payment.policy]);
      if (!pol || seenPay.has(id)) return;
      seenPay.add(id);
      pol.payments.push({ key:str(k), raw:merge("payment", rows.filter(x => str(x[f.payment.key]) === str(k) && str(x[f.payment.policy]) === str(r[f.payment.policy]))) });
    });

    /* Header. A psn_fullname with "|" lists several MDM persons, so the next name column is used. */
    const idNo = pickRows(f.searchId) ?? searched ?? null;
    const pickName = names => {
      let ambiguous = null;
      for (const n of [].concat(names)) { const v = pickRows(n); if (isNull(v)) continue; if (str(v).includes("|") && new Set(parts(v)).size > 1) { ambiguous = ambiguous || parts(v)[0]; continue; } return parts(v)[0]; }
      return ambiguous;
    };
    const mdmNames = [...new Set(parts(customer.psn_fullname))];
    const header = {
      idNo, idType: idNo ? (str(idNo)[0] === "2" ? "Iqama" : str(idNo)[0] === "1" ? "National ID" : null) : null,
      nameEn: pickName(f.nameEn), nameAr: pickName(f.nameAr), custId: pickRows(f.custId), branch: pickRows(f.branch),
      gender: collapse(pickRows(f.gender)), idTypeCode: collapse(pickRows(f.idTypeCode)), mdmNames,
      multiMatch: mdmNames.length > 1,
      goldenId: hasCol(f.goldenId) ? pickRows(f.goldenId) : undefined,       /* undefined = the view has no such column, so the screen shows nothing */
      since: hasCol(f.since) ? pickRows(f.since) : undefined,
      vip: hasCol(f.vip) ? (isNull(pickRows(f.vip)) ? null : Number(pickRows(f.vip)) === 1) : undefined,
      blacklist: hasCol(f.blacklist) ? (isNull(pickRows(f.blacklist)) ? null : R().yes.includes(str(pickRows(f.blacklist)).toUpperCase())) : undefined
    };

    const exceptions = motor.flatMap(p => p.exceptions).sort((a, b) => (day(b.date) || 0) - (day(a.date) || 0));

    /* Columns the API returned that are not in the known column list. Nothing is dropped. */
    const known = new Set(window.ALL_COLUMNS), other = {};
    rows.forEach(r => Object.keys(r).forEach(c => { if (!known.has(c) && isNull(other[c])) other[c] = r[c]; }));

    return { customer, header, motor, medgo, exceptions, other };
  }

  const endStatus = e => R().endorsementStatus({ approved:e.raw[e.line === "Motor" ? "end_mot_approved" : "end_mdg_approved"] });
  const isActiveException = x => !CFG().exceptionLog.closedStatuses.includes(String(x.status == null ? "" : x.status).trim().toUpperCase());
  const lookup = (group, code) => isNull(code) ? null : ((window.LOOKUPS[group] || {})[code] ?? code);

  window.Agent360Profile = { build, isNull, lookup, endStatus, cols, PREFIX, dateState, isActiveException, hasCol, collapse };
})();
