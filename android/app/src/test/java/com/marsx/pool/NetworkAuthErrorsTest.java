package com.marsx.pool;

import java.io.IOException;
import java.net.SocketTimeoutException;
import org.junit.Test;
import static org.junit.Assert.*;

public final class NetworkAuthErrorsTest {
    @Test public void separatesRejectedIdentityFromServerOutage() {
        assertEquals("AUTH-EXCHANGE-HTTP-401", NetworkAuthClient.failureCode(
                "AUTH-EXCHANGE", new NetworkAuthClient.HttpFailure(401)));
        assertEquals("AUTH-EXCHANGE-HTTP-503", NetworkAuthClient.failureCode(
                "AUTH-EXCHANGE", new NetworkAuthClient.HttpFailure(503)));
        assertEquals("AUTH-NONCE-TIMEOUT", NetworkAuthClient.failureCode(
                "AUTH-NONCE", new SocketTimeoutException()));
    }

    @Test public void doesNotExposeExceptionOrProviderPayloads() {
        assertEquals("AUTH-NONCE-NETWORK", NetworkAuthClient.failureCode(
                "AUTH-NONCE", new IOException("secret bearer token")));
        assertEquals("FARMER-HTTP-502", NetworkFarmerLiveClient.errorCode(
                502, "{\"error\":\"secret bearer token\"}"));
        assertEquals("FARMER-HTTP-503", NetworkFarmerLiveClient.errorCode(503, "<html>bad gateway</html>"));
    }

    @Test public void distinguishesFarmerConfigurationFromProviderFailure() {
        assertEquals("FARMER-SERVER-CONFIG", NetworkFarmerLiveClient.errorCode(
                503,"{\"error\":\"operator_not_configured\"}"));
        assertEquals("FARMER-AUTH-SERVICE", NetworkFarmerLiveClient.errorCode(
                503,"{\"error\":\"authentication_service_unavailable\"}"));
        assertEquals("FARMER-PROVIDER-AUTH", NetworkFarmerLiveClient.errorCode(
                502,"{\"error\":\"provider_authentication_failed\"}"));
    }
}
