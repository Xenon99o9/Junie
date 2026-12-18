from rest_framework.settings import api_settings
from rest_framework.throttling import ScopedRateThrottle


class DynamicScopedRateThrottle(ScopedRateThrottle):
    """ScopedRateThrottle that reads DEFAULT_THROTTLE_RATES dynamically."""

    def get_rate(self):
        if not getattr(self, "scope", None):
            return None
        return api_settings.DEFAULT_THROTTLE_RATES.get(self.scope)


class ImageUploadRateThrottle(DynamicScopedRateThrottle):
    """Apply the image_upload throttle only when an image file is uploaded."""

    scope = "image_upload"

    def allow_request(self, request, view):
        if "image" not in request.FILES:
            return True
        self.rate = self.get_rate()
        if self.rate is None:
            return True
        self.num_requests, self.duration = self.parse_rate(self.rate)
        return super(ScopedRateThrottle, self).allow_request(request, view)
