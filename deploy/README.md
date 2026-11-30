# Deploying Agent 360 on the Windows VM (IIS)

For DRV-DEN-WSD01 (Windows Server 2025). Needs IIS, URL Rewrite and Application Request Routing installed.

1. Copy the contents of the dist folder (it includes web.config) to C:\inetpub\agent360.
2. Open PowerShell as Administrator and run: deploy\iis\setup-iis.ps1 (it asks for the Denodo read only user and password, stores them only in web.config on the VM, creates the site on port 8080 and opens the port).
3. Test from the VM in a browser: http://localhost:8080/api/views/p_customer_profile_360_view?beneficiary_id=<an ID>&$format=json
   A JSON answer with an "elements" list means the page will work. Then open http://localhost:8080/ and search the same ID.

Notes: the API rule refuses anything except GET. The ID is in the URL, so it appears in IIS logs: restrict who can read them.

---

# Deploying Agent 360 on a Linux VM (nginx)

1. Copy the contents of the dist folder to /var/www/agent360 on the VM.
2. Copy deploy/nginx.conf to /etc/nginx/conf.d/agent360.conf and set server_name and the certificate.
3. Create /etc/nginx/agent360-denodo-auth.conf with one line, then chmod 600:
   proxy_set_header Authorization "Basic <base64 of user:password>";
   Use a Denodo user that can only read p_customer_profile_360_view.
4. nginx -t, then reload nginx.
5. Test the proxy from the VM: curl "http://localhost/api/views/p_customer_profile_360_view?beneficiary_id=<an ID>&%24format=json"
   A JSON answer with an "elements" list means the page will work.

Notes
* The page calls /api on its own server, so no CORS settings are needed on Denodo.
* The ID is in the URL, so it appears in nginx access logs. Restrict who can read them.
* All settings the page uses are in dist/js/config.js. Values missing in the API show as Null.
* Rebuild dist after any change: python3 tools/build_dist.py
