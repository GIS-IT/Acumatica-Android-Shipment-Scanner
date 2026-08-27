"""
Acumatica OData API client for fetching shipments with UPS tracking numbers.

Uses OAuth 2.0 Resource Owner Password Credentials (ROPC) flow.
Fetches data from Generic Inquiry via OData endpoint.
"""

import os
import time
from typing import Any, Dict, List, Optional, Tuple
import httpx


class AcumaticaClient:
    def __init__(self) -> None:
        self.base_url = os.getenv("ACUMATICA_BASE_URL", "").rstrip("/")
        self.client_id = os.getenv("ACUMATICA_CLIENT_ID", "")
        self.client_secret = os.getenv("ACUMATICA_CLIENT_SECRET", "")
        self.username = os.getenv("ACUMATICA_USERNAME", "")
        self.password = os.getenv("ACUMATICA_PASSWORD", "")
        self.scope = os.getenv("ACUMATICA_SCOPE", "api offline_access")
        
        # OData endpoint for the Generic Inquiry
        self.odata_endpoint = os.getenv("ACUMATICA_ODATA_ENDPOINT", "/odata/GI640627")
        
        # Field names in the OData response
        self.tracking_field = os.getenv("ACUMATICA_TRACKING_FIELD", "TrackingNbr")
        self.reference_field = os.getenv("ACUMATICA_REFERENCE_FIELD", "ShipmentNbr")
        self.customer_order_field = os.getenv("ACUMATICA_CUSTOMER_ORDER_FIELD", "CustomerOrderNbr")
        self.order_field = os.getenv("ACUMATICA_ORDER_FIELD", "OrderNbr")
        
        # Token storage
        self._access_token: Optional[str] = None
        self._refresh_token: Optional[str] = None
        self._expires_at: float = 0

    def _require_credentials(self) -> None:
        if not self.base_url:
            raise RuntimeError("Missing ACUMATICA_BASE_URL")
        if not self.client_id:
            raise RuntimeError("Missing ACUMATICA_CLIENT_ID")
        if not self.client_secret:
            raise RuntimeError("Missing ACUMATICA_CLIENT_SECRET")
        if not self.username or not self.password:
            raise RuntimeError("Missing ACUMATICA_USERNAME or ACUMATICA_PASSWORD")

    async def _get_access_token(self) -> str:
        """Get OAuth 2.0 access token using Resource Owner Password Credentials flow."""
        now = time.time()
        
        # Return cached token if still valid
        if self._access_token and now < self._expires_at - 60:
            return self._access_token
        
        # Try refresh token first if available
        if self._refresh_token:
            try:
                return await self._refresh_access_token()
            except Exception:
                # Refresh failed, fall through to full auth
                self._refresh_token = None
        
        # Full authentication
        token_url = f"{self.base_url}/identity/connect/token"
        
        data = {
            "grant_type": "password",
            "client_id": self.client_id,
            "client_secret": self.client_secret,
            "username": self.username,
            "password": self.password,
            "scope": self.scope,
        }

        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(
                token_url,
                data=data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            response.raise_for_status()
            payload = response.json()

        self._access_token = payload.get("access_token")
        self._refresh_token = payload.get("refresh_token")
        expires_in = payload.get("expires_in", 3600)
        self._expires_at = now + int(expires_in)
        
        if not self._access_token:
            raise RuntimeError("Acumatica OAuth response did not include access_token")
        
        return self._access_token

    async def _refresh_access_token(self) -> str:
        """Refresh the access token using the refresh token."""
        token_url = f"{self.base_url}/identity/connect/token"
        
        data = {
            "grant_type": "refresh_token",
            "client_id": self.client_id,
            "client_secret": self.client_secret,
            "refresh_token": self._refresh_token,
        }

        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(
                token_url,
                data=data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            response.raise_for_status()
            payload = response.json()

        self._access_token = payload.get("access_token")
        self._refresh_token = payload.get("refresh_token", self._refresh_token)
        expires_in = payload.get("expires_in", 3600)
        self._expires_at = time.time() + int(expires_in)
        
        if not self._access_token:
            raise RuntimeError("Acumatica token refresh did not include access_token")
        
        return self._access_token

    async def fetch_shipments(
        self,
        since_datetime: Optional[str] = None,
        top: Optional[int] = None,
        skip: Optional[int] = None,
        filter_expr: Optional[str] = None,
        orderby: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Fetch shipments from Acumatica OData Generic Inquiry.
        
        Args:
            since_datetime: ISO format datetime to filter records (not commonly supported by GI OData)
            top: Limit number of results ($top)
            skip: Skip records for pagination ($skip)
            filter_expr: OData filter expression ($filter)
            
        Returns:
            List of records from the Generic Inquiry
        """
        self._require_credentials()
        token = await self._get_access_token()
        
        records, _ = await self.fetch_shipments_page(
            since_datetime=since_datetime,
            top=top,
            skip=skip,
            filter_expr=filter_expr,
            orderby=orderby,
        )
        return records

    async def fetch_shipments_page(
        self,
        since_datetime: Optional[str] = None,
        top: Optional[int] = None,
        skip: Optional[int] = None,
        filter_expr: Optional[str] = None,
        orderby: Optional[str] = None,
        next_link: Optional[str] = None,
    ) -> Tuple[List[Dict[str, Any]], Optional[str]]:
        """
        Fetch a page of shipments from Acumatica OData Generic Inquiry.

        Returns:
            Tuple of (records, next_link)
        """
        self._require_credentials()
        token = await self._get_access_token()

        if next_link:
            url = next_link
            if url.startswith("/"):
                url = f"{self.base_url}{url}"
            params: Optional[Dict[str, str]] = None
        else:
            url = f"{self.base_url}{self.odata_endpoint}"
            params = {}
            if top:
                params["$top"] = str(top)
            if skip:
                params["$skip"] = str(skip)
            if filter_expr:
                params["$filter"] = filter_expr
            if orderby:
                params["$orderby"] = orderby
            if not params:
                params = None

        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        }

        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.get(
                url,
                headers=headers,
                params=params,
            )
            response.raise_for_status()
            data = response.json()

        next_link_value: Optional[str] = None
        if isinstance(data, dict):
            next_link_value = (
                data.get("@odata.nextLink")
                or data.get("odata.nextLink")
                or data.get("nextLink")
            )
            records = data.get("value", [])
            if isinstance(records, list):
                return records, next_link_value
        elif isinstance(data, list):
            return data, None

        return [], next_link_value

    def extract_tracking_numbers(self, records: List[Dict[str, Any]]) -> List[Dict[str, str]]:
        """
        Extract tracking numbers and references from OData records.
        
        Returns:
            List of dicts with 'tracking_number' and 'reference' keys
        """
        results: List[Dict[str, str]] = []
        
        for record in records:
            tracking = self._get_field_value(record, self.tracking_field)
            reference = self._get_field_value(record, self.reference_field)
            customer_order = self._get_field_value(record, self.customer_order_field)
            order_nbr = self._get_field_value(record, self.order_field)
            
            if tracking and self._is_ups_tracking(tracking):
                results.append({
                    "tracking_number": str(tracking).strip().upper(),
                    "reference": str(reference) if reference else None,
                    "customer_order_nbr": str(customer_order) if customer_order else None,
                    "order_nbr": str(order_nbr) if order_nbr else None,
                })
        
        return results

    @staticmethod
    def _get_field_value(record: Dict[str, Any], field_name: str) -> Any:
        """Get a field value from a record, handling various formats."""
        if not record or not field_name:
            return None
        
        # Direct field access
        if field_name in record:
            value = record[field_name]
            # Handle Acumatica's "value" wrapper pattern
            if isinstance(value, dict) and "value" in value:
                return value["value"]
            return value
        
        # Case-insensitive search
        field_lower = field_name.lower()
        for key, value in record.items():
            if key.lower() == field_lower:
                if isinstance(value, dict) and "value" in value:
                    return value["value"]
                return value
        
        return None

    @staticmethod
    def _is_ups_tracking(tracking: Any) -> bool:
        """Check if a tracking number looks like a UPS tracking number."""
        if not tracking:
            return False
        tracking = str(tracking).strip().upper()
        
        # UPS tracking numbers typically start with 1Z and are 18 chars
        if tracking.startswith("1Z") and len(tracking) == 18:
            return True
        
        # Also accept other formats that might be UPS
        # Mail Innovations, SurePost, etc. have different formats
        if len(tracking) >= 7 and tracking.isalnum():
            return True
        
        return False

    async def test_connection(self) -> Dict[str, Any]:
        """Test the connection to Acumatica and return status info."""
        try:
            self._require_credentials()
            token = await self._get_access_token()
            
            # Try to fetch a single record to verify OData endpoint works
            records = await self.fetch_shipments(top=1)
            
            return {
                "success": True,
                "authenticated": True,
                "endpoint": f"{self.base_url}{self.odata_endpoint}",
                "sample_record_count": len(records),
                "sample_record": records[0] if records else None,
            }
        except Exception as e:
            return {
                "success": False,
                "error": str(e),
                "endpoint": f"{self.base_url}{self.odata_endpoint}",
            }
