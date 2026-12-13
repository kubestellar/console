package kube

import "testing"

func TestValidateCRDIdentifier(t *testing.T) {
	valid := []string{"policy.karmada.io", "clusters", "kafka.strimzi.io", "scaledobjects", "k8s"}
	for _, v := range valid {
		if err := ValidateCRDIdentifier("group", v); err != nil {
			t.Errorf("ValidateCRDIdentifier(%q) unexpected error: %v", v, err)
		}
	}
	invalid := []string{"", "UPPER", "..evil", "trailing.", "has space", "a/b"}
	for _, v := range invalid {
		if err := ValidateCRDIdentifier("group", v); err == nil {
			t.Errorf("ValidateCRDIdentifier(%q) expected an error", v)
		}
	}
}

func TestValidateCRDVersion(t *testing.T) {
	valid := []string{"v1", "v1beta1", "v2alpha2", "v1beta2"}
	for _, v := range valid {
		if err := ValidateCRDVersion(v); err != nil {
			t.Errorf("ValidateCRDVersion(%q) unexpected error: %v", v, err)
		}
	}
	invalid := []string{"", "beta1", "1", "v1-gamma", "not-a-version"}
	for _, v := range invalid {
		if err := ValidateCRDVersion(v); err == nil {
			t.Errorf("ValidateCRDVersion(%q) expected an error", v)
		}
	}
}
