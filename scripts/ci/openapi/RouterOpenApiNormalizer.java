package ci.openapi;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.media.Schema;
import java.util.Map;
import org.openapitools.codegen.OpenAPINormalizer;

/** Checks only actual schema references for cycles until openapi-generator #25604 is fixed. */
public final class RouterOpenApiNormalizer extends OpenAPINormalizer {
    public RouterOpenApiNormalizer(OpenAPI openApi, Map<String, String> rules) {
        super(openApi, rules);
    }

    @Override
    @SuppressWarnings("rawtypes")
    protected boolean isSelfReference(String name, Schema schema) {
        return schema != null && schema.get$ref() != null && super.isSelfReference(name, schema);
    }
}
