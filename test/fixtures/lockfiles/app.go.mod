module github.com/someone/app

go 1.24.0

toolchain go1.24.3

require github.com/spf13/cobra v1.9.1

require (
	golang.org/x/text v0.26.0
	gopkg.in/yaml.v3 v3.0.1
	charm.land/bubbles/v2 v2.2.2 // indirect
	github.com/inconshreveable/mousetrap v1.1.0 // indirect
)

replace github.com/someone/fork => ../fork

exclude golang.org/x/net v0.1.0
