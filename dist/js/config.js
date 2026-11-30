/* ============================================================================
   Agent 360 configuration. This is the one file to edit when connecting the real API.
   ========================================================================== */
window.AGENT360 = {

  /* 1. DATA SOURCE
     true  = read the local mock rows in data/mock_rows.js (no network).
     false = call the Denodo API described in `api` below. */
  useMock: false,

  /* 2. API CONNECTION (used when useMock is false).
     Denodo exposes ONE REST web service for both lines: p_customer_profile_360_view in database tawuniya_ccds
     (Design Studio shows /server/tawuniya_ccds/p_customer_profile_360_view). Motor and Medgo columns come back in the same rows.
     The browser never talks to Denodo directly. It calls /api on the same server (nginx, see deploy/nginx.conf), which forwards to
     http://drv-den-vdpd01.tawn.com:9090/server/tawuniya_ccds/p_customer_profile_360_view/ and adds the Denodo credentials. */
  api: {
    baseUrl: "",                                   /* empty = same server as the page, the nginx proxy handles /api */
    searchParam: "beneficiary_id",                  /* the one search input */
    method: "GET",
    extraParams: { "$format": "json" },            /* Denodo RESTful web service format switch */
    headers: {},                                   /* leave empty: the proxy adds authentication, never put passwords here */
    timeoutMs: 15000,
    endpoints: [
      { name: "Customer profile", path: "/api/views/p_customer_profile_360_view" }   /* nginx maps /api/ to /server/tawuniya_ccds/p_customer_profile_360_view/ (OpenAPI path: /views/p_customer_profile_360_view) */
    ]
    /* To test without the proxy, set baseUrl to "http://drv-den-vdpd01.tawn.com:9090" and path to "/server/tawuniya_ccds/p_customer_profile_360_view/views/p_customer_profile_360_view".
       That needs CORS enabled on Denodo and, if it asks for a login, a header, so use it for testing only. */
  },

  /* The value typed in the search box must match this before the API is called. Loosen it if beneficiary_id is not always 10 digits. */
  idPattern: "^[12]\\d{9}$",

  /* 2b. BACKUP. If the API cannot be reached (network error, timeout or an error status), the screen loads a saved sample from
     data/backup_sample.js (the two real sample datasets from Denodo) and shows a clear banner. An empty answer from a working API
     is NOT a failure: it shows "No customer found".
     matchIdOnly: true  = use the backup only when the searched ID is one of the sample IDs.
     matchIdOnly: false = use the backup for any search (the Motor sample unless the searched ID is the Medgo sample). */
  backup: { enabled: false, matchIdOnly: true, defaultId: "" },

  /* 3. RESPONSE PARSING. Denodo normally returns { elements: [ ...rows ] }. The parser also accepts a bare array. */
  responseRowPaths: ["elements", "data", "rows", "items", "result"],

  /* 4. WHICH COLUMN FEEDS EACH OF THE MAIN SCREEN FIELDS (p_customer_profile_360_view).
     If Denodo renames a column, change it here and nothing else. Every other column still appears under "All attributes". */
  fields: {
    searchId:        ["beneficiary_id", "psn_x_infac360in_governmentid"],   /* first one that is not Null; falls back to the searched value */
    nameEn:          ["psn_fullname", "plcmt_e_name"],                      /* English name. A psn_fullname with "|" means several MDM persons matched, so the next column is used. */
    nameAr:          ["plcmt_a_name"],                                       /* Arabic name */
    custId:          "cli_cust_id",
    branch:          "cli_branch_code",
    gender:          "psn_gender",
    idTypeCode:      "psn_x_id_type_code",
    /* Optional columns, used only when the view has them (they are not in p_customer_profile_360_view today). */
    goldenId:        ["psn_businessid", "cli_mdmid"],
    vip:             "psn_x_is_vip",
    blacklist:       "cli_blacklist_flag",
    since:           "cli_insert_date",
    motor: {
      key:     "plcmt_policy_no",
      from:    "plcmt_date_from",     /* Active or Inactive is decided from these two dates */
      to:      "plcmt_date_to",
      quotation: "plcmt_quotation_no",                       /* links a policy to its endorsements, there is no policy number on the endorsement */
      endorsementQuotation: "end_mot_quotation_no", endorsementKey: "end_mot_endt_no"
    },
    medgo: {
      key:     "plc_mdg_policy_no",
      from:    "plc_mdg_date_from",
      to:      "plc_mdg_date_to",
      quotation: "plc_mdg_quotation_no",
      endorsementKey: "end_mdg_endt_no", endorsementPolicy: "end_mdg_policy_no",
      planClass: "mem_class_name"
    },
    member:  { key: "mem_member_code", quotation: "mem_quotation_no" },
    payment: { key: "arx_trx_no", policy: "arx_policy_no", isDebit: "arx_debit", amount: "arx_amount" }
  },

  /* Exception log. Only the Motor dataset has one (the motor_logs_* columns), Medgo has none.
     A log entry is one failed or pending action on an endorsement of a policy. */
  exceptionLog: {
    policy:  "motor_logs_end_policy_no",
    endorsement: "motor_logs_end_endt_no",
    date:    "motor_logs_end_endt_date",
    message: "motor_logs_status_description",
    status:  "motor_logs_status_code",
    prefix:  "motor_logs_",
    /* Any status in this list counts as closed. Everything else, for example Failed or Pending, is an active exception. Confirm the status values with Denodo. */
    closedStatuses: ["SUCCESS", "SUCCEEDED", "SUCCESSFUL", "COMPLETED", "DONE", "OK", "PROCESSED"]
  },

  /* 5. VALUE RULES that depend on how Tawuniya fills the columns. Confirm these with the Denodo team. */
  rules: {
    yes: ["Y", "YES", "1", "TRUE"],
    isDebit: v => ["Y", "D", "DEBIT", "1", "TRUE"].includes(String(v).toUpperCase()),   /* arx_debit meaning is assumed */
    /* Endorsement status comes from end_mot_approved and end_mdg_approved only: Y is Completed, N is Uncompleted. */
    endorsementStatus: e => {                      /* e = { approved } */
      const a = String(e.approved == null ? "" : e.approved).trim().toUpperCase();
      return a === "Y" ? "Completed" : a === "N" ? "Uncompleted" : null;
    }
  },

  /* 6. LOOKUPS (code to name). Replace window.LOOKUPS from data/lookups.js with the real tables when they are available. */
};
