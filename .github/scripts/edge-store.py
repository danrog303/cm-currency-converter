import importlib.util
import json
import os
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen


API = "https://api.addons.microsoftedge.microsoft.com/v1"
STORE_DETAILS_URL = "https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid"
CERTIFICATION_NOTES = """The extension fetches exchange rates from our own API
(https://34wx13a345.execute-api.eu-central-1.amazonaws.com/Prod/currency/{code}).
Only the selected currency code is sent; no user data is collected."""


class SubmissionInProgress(Exception):
    pass


# Edge packages are Chromium packages, so they share the Chrome validation and version rules.
def load_chrome_store():
    script = Path(__file__).with_name("chrome-store.py")
    spec = importlib.util.spec_from_file_location("chrome_store", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


chrome_store = load_chrome_store()


# The Add-ons API cannot read versions, so this reads the published version from the public store page data.
# This endpoint is undocumented, and it does not show a version that is still in review.
def published_version(crx_id):
    url = f"{STORE_DETAILS_URL}/{quote(crx_id, safe='')}"
    request = Request(url, headers={"Accept": "application/json"})
    try:
        with urlopen(request, timeout=60) as response:
            body = response.read()
    except HTTPError as error:
        if error.code != 404:
            raise
        body = b""

    details = json.loads(body) if body.strip() else {}
    version = details.get("version") if isinstance(details, dict) else None
    if not version:
        raise ValueError(f"Edge Add-ons has no published version of {crx_id}. Publish the first version manually")
    return version


def api_request(url, data=None, content_type=None, *, method=None):
    headers = {
        "Authorization": f"ApiKey {os.environ['EDGE_API_KEY']}",
        "X-ClientID": os.environ["EDGE_CLIENT_ID"],
    }
    if content_type:
        headers["Content-Type"] = content_type
    request = Request(url, data=data, headers=headers, method=method)
    with urlopen(request, timeout=120) as response:
        body = response.read()
        location = response.headers.get("Location", "")
    return json.loads(body) if body.strip() else {}, location


# The Location header holds the operation ID. Take the last path segment in case it is a full path.
def operation_id(location):
    operation = location.rstrip("/").rsplit("/", 1)[-1]
    if not operation:
        raise ValueError("Edge Add-ons API did not return an operation ID")
    return operation


def wait_for_operation(status_url, action):
    for _ in range(60):
        operation, _ = api_request(status_url)
        status = operation.get("status")
        if status == "Succeeded":
            return operation
        if status == "Failed":
            error_code = operation.get("errorCode")
            details = operation.get("message") or "no details"
            errors = operation.get("errors") or []
            if errors:
                details = f"{details} {json.dumps(errors)}"
            if error_code == "InProgressSubmission":
                raise SubmissionInProgress(details)
            raise ValueError(f"Edge Add-ons {action} failed ({error_code or 'no error code'}): {details}")
        time.sleep(5)
    raise ValueError(f"Edge Add-ons {action} is still in progress")


def submit(package, version):
    crx_id = os.environ["EDGE_CRX_ID"]
    existing = published_version(crx_id)
    if chrome_store.version_key(version) <= chrome_store.version_key(existing):
        print(f"Skipping upload of {version}. Edge Add-ons version: {existing}")
        return

    product_url = f"{API}/products/{quote(os.environ['EDGE_PRODUCT_ID'], safe='')}"
    upload_url = f"{product_url}/submissions/draft/package"
    _, location = api_request(upload_url, package.read_bytes(), "application/zip")
    upload_status_url = f"{upload_url}/operations/{operation_id(location)}"
    wait_for_operation(upload_status_url, "upload")

    submissions_url = f"{product_url}/submissions"
    notes = json.dumps({"notes": CERTIFICATION_NOTES}).encode("utf-8")
    _, location = api_request(submissions_url, notes, "application/json")
    publish_status_url = f"{submissions_url}/operations/{operation_id(location)}"
    publish = wait_for_operation(publish_status_url, "publish")
    print(f"Edge Add-ons version {version}: {publish.get('message')}")


if __name__ == "__main__":
    command, filename = sys.argv[1:]
    package = Path(filename)
    try:
        version = chrome_store.validate_package(package)
        print(f"Validated Edge extension package {version}")
        if command == "submit":
            submit(package, version)
        elif command != "validate":
            raise ValueError(f"Unknown command: {command}")
    except SubmissionInProgress as error:
        print(f"::warning::Skipped Edge Add-ons submission of {version}. An earlier submission is still in review: {error}")
    except HTTPError as error:
        try:
            details = json.dumps(json.load(error))
        except ValueError:
            details = error.reason
        sys.exit(f"Edge Add-ons returned HTTP {error.code}: {details}")
