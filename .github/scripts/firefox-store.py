import base64
import hashlib
import hmac
import json
import os
import re
import sys
import time
import uuid
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen
from zipfile import ZipFile


API = "https://addons.mozilla.org/api/v5"
PACKAGE_JSON = Path(__file__).resolve().parents[2] / "plasmo-extension/package.json"
APPROVAL_NOTES = """Build instructions (Linux/macOS/Windows):
1. Install Node.js 22 or newer and pnpm 10 or newer (npm install -g pnpm).
2. Unzip the source archive and enter the plasmo-extension directory.
3. Run: pnpm install --frozen-lockfile
4. Run: pnpm build --target=firefox-mv3
The built extension is in build/firefox-mv3-prod and matches the uploaded package.

The extension fetches exchange rates from our own API
(https://34wx13a345.execute-api.eu-central-1.amazonaws.com/Prod/currency/{code}).
Only the selected currency code is sent; no user data is collected."""


def version_key(version):
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){0,3}", version):
        raise ValueError(f"Unsupported Firefox add-on version: {version}")
    parts = tuple(map(int, version.split(".")))
    return parts + (0,) * (4 - len(parts))


def validate_package(package):
    package_json = json.loads(PACKAGE_JSON.read_text(encoding="utf-8"))
    expected_settings = package_json["manifest"]["overrides"]["firefox"]["browser_specific_settings"]
    expected_gecko = expected_settings["gecko"]
    expected_gecko_android = expected_settings["gecko_android"]

    with ZipFile(package) as archive:
        damaged = archive.testzip()
        if damaged:
            raise ValueError(f"Damaged ZIP entry: {damaged}")

        manifest = json.loads(archive.read("manifest.json"))
        if manifest["manifest_version"] != 3:
            raise ValueError("Expected Manifest V3")

        version = manifest["version"]
        version_key(version)
        if version != package_json["version"]:
            raise ValueError("Firefox manifest version differs from package.json")

        browser_settings = manifest.get("browser_specific_settings", {})
        gecko = browser_settings.get("gecko", {})
        if gecko.get("id") != expected_gecko["id"]:
            raise ValueError("Firefox add-on ID differs from package.json")
        # Without gecko_android, AMO lists the add-on for desktop Firefox only.
        if browser_settings.get("gecko_android") != expected_gecko_android:
            raise ValueError("Firefox for Android settings differ from package.json")
        if "data_collection_permissions" not in gecko:
            raise ValueError("Firefox data_collection_permissions are missing")
        if "storage" not in manifest.get("permissions", []):
            raise ValueError("Firefox storage permission is missing")

        files = {manifest["action"]["default_popup"], *manifest["icons"].values()}
        for script in manifest["content_scripts"]:
            if script["matches"] != ["https://www.cardmarket.com/*"]:
                raise ValueError("Content scripts must match only Cardmarket")
            files.update(script.get("js", []))
            files.update(script.get("css", []))

        missing = files.difference(archive.namelist())
        if missing:
            raise ValueError(f"Manifest files missing from ZIP: {sorted(missing)}")
        return version, gecko["id"]


def base64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


# AMO accepts a JWT signed with HMAC-SHA256 that expires at most five minutes after it was issued.
def jwt_token():
    issued_at = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    claims = {
        "iss": os.environ["AMO_JWT_ISSUER"],
        "jti": str(uuid.uuid4()),
        "iat": issued_at,
        "exp": issued_at + 60,
    }
    encoded_header = base64url(json.dumps(header).encode("utf-8"))
    encoded_claims = base64url(json.dumps(claims).encode("utf-8"))
    signing_input = f"{encoded_header}.{encoded_claims}".encode("ascii")
    secret = os.environ["AMO_JWT_SECRET"].encode("utf-8")
    signature = hmac.new(secret, signing_input, hashlib.sha256).digest()
    return f"{encoded_header}.{encoded_claims}.{base64url(signature)}"


def multipart_body(fields, files):
    boundary = uuid.uuid4().hex
    parts = []
    for name, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode("utf-8")
        )
    for name, path in files.items():
        disposition = f'Content-Disposition: form-data; name="{name}"; filename="{path.name}"'
        file_header = f"--{boundary}\r\n{disposition}\r\nContent-Type: application/zip\r\n\r\n"
        parts.append(file_header.encode("utf-8") + path.read_bytes() + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def store_request(url, data=None, content_type=None, *, method=None):
    headers = {"Authorization": f"JWT {jwt_token()}"}
    if content_type:
        headers["Content-Type"] = content_type
    request = Request(url, data=data, headers=headers, method=method)
    with urlopen(request, timeout=120) as response:
        return json.load(response)


def store_versions(addon_url):
    url = f"{addon_url}/versions/?filter=all_with_unlisted&page_size=50"
    versions = []
    while url:
        page = store_request(url)
        versions.extend(entry["version"] for entry in page["results"])
        url = page.get("next")
    return versions


def validation_errors(upload):
    messages = upload.get("validation", {}).get("messages", [])
    return [message.get("message", "") for message in messages if message.get("type") == "error"]


def wait_for_validation(upload_url):
    for _ in range(60):
        upload = store_request(upload_url)
        if upload.get("processed"):
            return upload
        time.sleep(5)
    raise ValueError("AMO is still validating the upload")


def submit(package, source, version, addon_id):
    addon_url = f"{API}/addons/addon/{quote(addon_id, safe='')}"
    try:
        existing_versions = store_versions(addon_url)
    except HTTPError as error:
        if error.code != 404:
            raise
        raise ValueError(f"Add-on {addon_id} is not on AMO yet. Submit its first version manually") from error

    if any(version_key(version) <= version_key(existing) for existing in existing_versions):
        print(f"Skipping upload of {version}. AMO versions: {', '.join(existing_versions)}")
        return

    upload_data, upload_type = multipart_body({"channel": "listed"}, {"upload": package})
    upload = store_request(f"{API}/addons/upload/", upload_data, upload_type)
    upload = wait_for_validation(upload["url"])
    if not upload.get("valid"):
        errors = "; ".join(validation_errors(upload)) or "no details"
        raise ValueError(f"AMO validation failed: {errors}")
    if upload.get("version") != version:
        raise ValueError("AMO parsed an unexpected package version")

    version_data, version_type = multipart_body({"upload": upload["uuid"]}, {"source": source})
    created = store_request(f"{addon_url}/versions/", version_data, version_type)

    notes = json.dumps({"approval_notes": APPROVAL_NOTES}).encode("utf-8")
    store_request(f"{addon_url}/versions/{created['id']}/", notes, "application/json", method="PATCH")
    print(f"AMO version {created['version']}: {created['file']['status']}")


if __name__ == "__main__":
    command, *filenames = sys.argv[1:]
    try:
        package = Path(filenames[0])
        version, addon_id = validate_package(package)
        print(f"Validated Firefox add-on package {version}")
        if command == "submit":
            submit(package, Path(filenames[1]), version, addon_id)
        elif command != "validate":
            raise ValueError(f"Unknown command: {command}")
    except HTTPError as error:
        try:
            details = json.dumps(json.load(error))
        except ValueError:
            details = error.reason
        sys.exit(f"AMO API returned HTTP {error.code}: {details}")
