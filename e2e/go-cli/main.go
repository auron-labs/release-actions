// Command release-actions-e2e-cli prints its version, so a release or
// preview built by release-actions can be checked by running it.
package main

import "fmt"

// version is linked by GoReleaser from the release tag.
var version = "dev"

func main() {
	fmt.Println(version)
}
