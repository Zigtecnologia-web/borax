# Testa o passo de publicação em uma pasta descartável, sem acesso ao GitHub.
require "tmpdir"
require "yaml"
require "open3"
require "digest"

job = YAML.load_file(".github/workflows/release.yml").fetch("jobs").fetch("publish")
script = job.fetch("steps").last.fetch("run")
env = { "GITHUB_REPOSITORY" => "fixture/borax", "TAG" => "v1.2.3" }
Dir.mktmpdir do |root|
  Dir.chdir(root) do
    Dir.mkdir("packages")
    File.write("packages/BORAX-1.2.3-universal.dmg", "mac")
    File.write("packages/BÓRAX setup.exe", "windows")
    run = lambda do
      Open3.capture3(env, "bash", "-e", "-c", "gh() { echo \"$@\"; }\n" + script)
    end
    out, _, status = run.call
    raise "Publicação incompleta" if status.success? || !out.empty?
    File.write("packages/borax.deb", "linux")
    out, err, status = run.call
    raise err unless status.success? && out.include?("release create") && out.include?("-- v1.2.3 ")
    sums = File.readlines("packages/SHA256SUMS")
    raise "Esperava três pacotes" unless sums.size == 3
    sums.each do |line|
      hash, path = line.split
      raise path unless out.include?(path) && Digest::SHA256.file("packages/#{path}").hexdigest == hash
    end
  end
end
puts "OK: publicação simulada, três hashes e bloqueio de pacote ausente"
