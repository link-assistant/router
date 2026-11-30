package ci.openapi;

import org.openapitools.codegen.CodegenParameter;
import org.openapitools.codegen.languages.PhpClientCodegen;

/** Handles unconstrained PHP parameter examples until openapi-generator #25870 is fixed. */
public final class RouterPhpCodegen extends PhpClientCodegen {
    @Override
    public void setParameterExampleValue(CodegenParameter parameter) {
        String type = parameter.baseType == null ? parameter.dataType : parameter.baseType;
        if (!"mixed".equals(type) || parameter.isString || parameter.isFile) {
            super.setParameterExampleValue(parameter);
            return;
        }

        String example = parameter.defaultValue == null ? parameter.example : parameter.defaultValue;
        if (example == null) {
            parameter.example = "NULL";
        } else if (Boolean.TRUE.equals(parameter.isArray)) {
            parameter.example = "array(" + example + ")";
        } else if (Boolean.TRUE.equals(parameter.isMap)) {
            parameter.example = "array('key' => " + example + ")";
        } else {
            parameter.example = example;
        }
    }
}
