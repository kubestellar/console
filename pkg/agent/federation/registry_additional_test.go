package federation

import "testing"

func TestRegistry_RegisterOverwriteReplacesProviderAndAllReturnsCopy(t *testing.T) {
	Reset()
	defer Reset()

	first := &fakeProvider{name: ProviderOCM}
	replacement := &fakeProvider{name: ProviderOCM}
	Register(first)
	Register(replacement)

	got, ok := Get(ProviderOCM)
	if !ok || got != replacement {
		t.Fatalf("Get should return replacement provider: ok=%v got=%v", ok, got)
	}

	all := All()
	if len(all) != 1 {
		t.Fatalf("All returned %d providers, want 1", len(all))
	}
	all[0] = first

	got, ok = Get(ProviderOCM)
	if !ok || got != replacement {
		t.Fatalf("mutating All() result should not affect registry: ok=%v got=%v", ok, got)
	}
}

// TestSortProviders_SortsOutOfOrderSlice exercises sortProviders on a
// deliberately unsorted slice so the swap statement is executed on every
// run. The registry-level tests (TestRegistry_RegisterAndGet,
// TestFanOut_OneProviderErrorDoesNotPoisonOthers) can only reach the swap
// when Go's randomized map iteration hands All() a pre-sorted copy — the
// pair (ocm, karmada) comes out lexicographic on roughly half of all
// iterations, so those tests covered the swap only probabilistically and
// the package ratchet (99.5 floor vs 24/25 statements) failed on main when
// both draws landed sorted (kubestellar/console#25467). This test pins the
// ordering contract deterministically instead.
func TestSortProviders_SortsOutOfOrderSlice(t *testing.T) {
	ps := []Provider{
		&fakeProvider{name: ProviderOCM},        // "ocm" sorts last...
		&fakeProvider{name: ProviderKarmada},    // ...before "karmada".
		&fakeProvider{name: ProviderCAPI},       // "capi" sorts first.
		&fakeProvider{name: ProviderClusternet}, // "clusternet" after "capi".
	}

	sortProviders(ps)

	want := []FederationProviderName{ProviderCAPI, ProviderClusternet, ProviderKarmada, ProviderOCM}
	for i, p := range ps {
		if p.Name() != want[i] {
			t.Fatalf("sortProviders: position %d got %q want %q (full order: %v)", i, p.Name(), want[i], names(ps))
		}
	}
}

// names returns the provider names in slice order for failure messages.
func names(ps []Provider) []FederationProviderName {
	out := make([]FederationProviderName, 0, len(ps))
	for _, p := range ps {
		out = append(out, p.Name())
	}
	return out
}
