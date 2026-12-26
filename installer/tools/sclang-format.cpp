/*
 * sclang-format - format StainlessC sources with clang-format.
 *
 * clang-format only knows C/C++ tokens.  StainlessC adds the atomic operators
 * :=, @, @=, @op=, the @critical statement and Struct::method definitions.
 * This wrapper temporarily rewrites the atomic operators into unique C
 * identifiers (and @critical into a unique if-statement), runs clang-format,
 * and restores the original StainlessC tokens afterwards.  Comments and
 * string/character literals are scanned so their contents are never rewritten.
 *
 * The wrapper is installed next to clang-format in the StainlessC toolchain:
 *
 *   <prefix>/bin/sclang-format
 *   <prefix>/bin/clang-format
 *   <prefix>/share/sclang-format/.clang-format
 *
 * The bundled style is used when the source file has no project-level
 * .clang-format / _clang-format in its directory or one of its parents.
 */

#if defined(__APPLE__)
#define _DARWIN_C_SOURCE
#else
#define _GNU_SOURCE
#endif

#include <algorithm>
#include <cctype>
#include <cerrno>
#include <climits>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#if defined(__APPLE__)
#include <mach-o/dyld.h>
#endif
#if defined(__CYGWIN__)
#include <sys/cygwin.h>
#endif
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

namespace {

using std::string;
using std::vector;

struct OperatorMap
{
  const char *op;
  const char *suffix;
};

/* Longest operators first. */
const OperatorMap kOperators[] = {
  {"@<<=", "AT_SHL_EQ"},
  {"@>>=", "AT_SHR_EQ"},
  {"@+=", "AT_PLUS_EQ"},
  {"@-=", "AT_MINUS_EQ"},
  {"@*=", "AT_STAR_EQ"},
  {"@/=", "AT_SLASH_EQ"},
  {"@%=", "AT_PERCENT_EQ"},
  {"@&=", "AT_AND_EQ"},
  {"@|=", "AT_OR_EQ"},
  {"@^=", "AT_XOR_EQ"},
  {"@=", "AT_EQ"},
  {":=", "COLON_EQ"},
};

const char kCriticalWord[] = "@critical";
const char kCriticalKeyword[] = "if (%sCRITICAL)";

void usage (std::ostream &out)
{
  out <<
    "Usage: sclang-format [clang-format options] [file ...]\n"
    "\n"
    "Format StainlessC sources with clang-format.  StainlessC operators\n"
    "(:=, @, @=, @op=, @critical) are protected while clang-format runs and\n"
    "restored afterwards.  With no file arguments the source is read from\n"
    "standard input and the result is written to standard output.\n"
    "\n"
    "Options:\n"
    "  -i, --in-place       format the files in place\n"
    "  -h, --help           show this help\n"
    "  --version            show the wrapper and clang-format versions\n"
    "  --style=...          passed to clang-format; --style=file uses the\n"
    "                       project .clang-format or the bundled style\n"
    "\n"
    "Other clang-format options are passed through, for example\n"
    "  sclang-format --style=Google -i src/main.sclang\n"
    "A project .clang-format or _clang-format is discovered starting from\n"
    "the directory of each source file.\n";
}

bool file_exists (const string &path)
{
  struct stat st;
  return stat (path.c_str (), &st) == 0 && S_ISREG (st.st_mode);
}

bool dir_exists (const string &path)
{
  struct stat st;
  return stat (path.c_str (), &st) == 0 && S_ISDIR (st.st_mode);
}

string real_path (const string &path)
{
  char buf[PATH_MAX];
  if (realpath (path.c_str (), buf) == nullptr)
    return string ();
  return string (buf);
}

string trim_trailing_slashes (string path)
{
  while (path.size () > 1 && path.back () == '/')
    path.pop_back ();
  return path;
}

#if defined(__CYGWIN__)
string native_path (const string &path)
{
  if (path.empty ())
    return path;
  char buf[PATH_MAX];
  if (cygwin_conv_path (CCP_POSIX_TO_WIN_A, path.c_str (), buf, sizeof (buf)) == 0)
    return string (buf);
  return path;
}
#else
string native_path (const string &path)
{
  return path;
}
#endif

string dir_name (const string &path)
{
  string p = trim_trailing_slashes (path);
  size_t slash = p.find_last_of ('/');
  if (slash == string::npos)
    return ".";
  if (slash == 0)
    return "/";
  return p.substr (0, slash);
}

string executable_path ()
{
  char buf[PATH_MAX];
#if defined(__APPLE__)
  uint32_t size = sizeof (buf);
  if (_NSGetExecutablePath (buf, &size) != 0)
    return string ();
  buf[sizeof (buf) - 1] = '\0';
#else
  ssize_t len = readlink ("/proc/self/exe", buf, sizeof (buf) - 1);
  if (len <= 0)
    return string ();
  buf[len] = '\0';
#endif
  string resolved = real_path (buf);
  return resolved.empty () ? string (buf) : resolved;
}

string find_clang_format ()
{
  const char *env = getenv ("SCLANG_FORMAT_CLANG_FORMAT");
  if (env != nullptr && *env != '\0' && access (env, X_OK) == 0)
    return string (env);

  string exe = executable_path ();
  if (!exe.empty ())
    {
      const string dir = dir_name (exe);

      /* Internal location in an installed toolchain. */
      string engine = dir + "/../libexec/sclang-format/clang-format";
#if defined(_WIN32)
      engine += ".exe";
#endif
      if (access (engine.c_str (), X_OK) == 0)
        return engine;

      /* Also allow clang-format next to the wrapper for development builds. */
      engine = dir + "/clang-format";
#if defined(_WIN32)
      engine += ".exe";
#endif
      if (access (engine.c_str (), X_OK) == 0)
        return engine;
    }

  /* execvp-style lookup in PATH. */
  return string ("clang-format");
}

string bundled_style ()
{
  string exe = executable_path ();
  if (exe.empty ())
    return string ();
  string path = dir_name (exe) + "/../share/sclang-format/.clang-format";
  string resolved = real_path (path);
  if (!resolved.empty () && file_exists (resolved))
    return resolved;
  return string ();
}

string find_project_config (const string &start_dir)
{
  string dir = real_path (start_dir);
  if (dir.empty ())
    dir = start_dir;
  dir = trim_trailing_slashes (dir);

  if (!dir_exists (dir))
    {
      string parent = dir_name (dir);
      if (parent == dir)
        return string ();
      return find_project_config (parent);
    }

  for (;;)
    {
      string candidate = dir + "/.clang-format";
      if (file_exists (candidate))
        return real_path (candidate);

      candidate = dir + "/_clang-format";
      if (file_exists (candidate))
        return real_path (candidate);

      string parent = dir_name (dir);
      if (parent.empty () || parent == dir)
        break;
      dir = parent;
    }

  return string ();
}

bool read_stream (std::istream &in, string &out)
{
  std::ostringstream buffer;
  buffer << in.rdbuf ();
  if (in.bad ())
    return false;
  out = buffer.str ();
  return true;
}

bool read_file (const string &path, string &out)
{
  std::ifstream in (path, std::ios::binary);
  if (!in)
    return false;
  return read_stream (in, out);
}

bool write_file (const string &path, const string &data)
{
  std::ofstream out (path, std::ios::binary | std::ios::trunc);
  if (!out)
    return false;
  out.write (data.data (), static_cast<std::streamsize> (data.size ()));
  return out.good ();
}

bool read_stdin (string &out)
{
  return read_stream (std::cin, out);
}

void append_placeholder (string &out, const string &prefix, const char *suffix)
{
  out += prefix;
  out += suffix;
}

/* Replace every literal tilde, including tildes inside comments and literals,
   so the unary @ -> ~ transformation and its later restore cannot touch
   user text. */
string protect_tildes (const string &src, const string &raw_tilde)
{
  string out;
  out.reserve (src.size ());
  for (char c : src)
    {
      if (c == '~')
        out += raw_tilde;
      else
        out.push_back (c);
    }
  return out;
}

string make_prefix (const string &src)
{
  const string base = "SCLANG_FMT_" + std::to_string (static_cast<long> (getpid ())) + "_";
  for (int i = 0; i < 1000; ++i)
    {
      string candidate = base + std::to_string (i) + "_";
      if (src.find (candidate) == string::npos)
        return candidate;
    }
  /* Practically unreachable; keep the placeholder name unique anyway. */
  return base + "FALLBACK_";
}

bool word_boundary (const string &s, size_t pos)
{
  if (pos >= s.size ())
    return true;
  unsigned char c = static_cast<unsigned char> (s[pos]);
  return !(std::isalnum (c) || c == '_');
}

string transform_source (const string &src, string &prefix)
{
  prefix = make_prefix (src);
  const string raw_tilde = prefix + "RAW_TILDE";
  string protected_src = protect_tildes (src, raw_tilde);

  string out;
  out.reserve (protected_src.size () + 64);

  enum State { Normal, LineComment, BlockComment, StringLiteral, CharLiteral };
  State state = Normal;

  size_t i = 0;
  const size_t n = protected_src.size ();

  while (i < n)
    {
      char c = protected_src[i];

      if (state == Normal)
        {
          if (c == '/' && i + 1 < n && protected_src[i + 1] == '/')
            {
              out += "//";
              i += 2;
              state = LineComment;
              continue;
            }
          if (c == '/' && i + 1 < n && protected_src[i + 1] == '*')
            {
              out += "/*";
              i += 2;
              state = BlockComment;
              continue;
            }
          if (c == '"')
            {
              out.push_back (c);
              ++i;
              state = StringLiteral;
              continue;
            }
          if (c == '\'')
            {
              out.push_back (c);
              ++i;
              state = CharLiteral;
              continue;
            }

          if (c == '@'
              && protected_src.compare (i, sizeof (kCriticalWord) - 1,
                                        kCriticalWord) == 0
              && word_boundary (protected_src, i + sizeof (kCriticalWord) - 1))
            {
              char buf[sizeof (kCriticalKeyword) + 256];
              std::snprintf (buf, sizeof (buf), kCriticalKeyword, prefix.c_str ());
              out += buf;
              i += sizeof (kCriticalWord) - 1;
              continue;
            }

          bool matched = false;
          for (const OperatorMap &entry : kOperators)
            {
              size_t len = std::strlen (entry.op);
              if (protected_src.compare (i, len, entry.op) == 0)
                {
                  append_placeholder (out, prefix, entry.suffix);
                  i += len;
                  matched = true;
                  break;
                }
            }
          if (matched)
            continue;

          if (c == '@')
            {
              /* The remaining @ is the unary atomic read.  A unary ~ is a C
                 operator, so clang-format keeps it attached to its operand. */
              out.push_back ('~');
              ++i;
              continue;
            }

          out.push_back (c);
          ++i;
          continue;
        }

      if (state == LineComment)
        {
          out.push_back (c);
          ++i;
          if (c == '\\' && i < n && protected_src[i] == '\n')
            {
              out.push_back ('\n');
              ++i;
              continue;
            }
          if (c == '\n')
            state = Normal;
          continue;
        }

      if (state == BlockComment)
        {
          if (c == '*' && i + 1 < n && protected_src[i + 1] == '/')
            {
              out += "*/";
              i += 2;
              state = Normal;
              continue;
            }
          out.push_back (c);
          ++i;
          continue;
        }

      /* String or character literal. */
      out.push_back (c);
      ++i;
      if (c == '\\' && i < n)
        {
          out.push_back (protected_src[i]);
          ++i;
          continue;
        }
      if ((state == StringLiteral && c == '"')
          || (state == CharLiteral && c == '\''))
        state = Normal;
    }

  return out;
}

/* clang-format may change the whitespace in "if (PREFIXCRITICAL)".  Find the
   placeholder and replace the surrounding if-condition with @critical. */
string restore_critical (string s, const string &placeholder)
{
  const string needle = placeholder;
  size_t pos = 0;

  while ((pos = s.find (needle, pos)) != string::npos)
    {
      size_t p = pos;
      while (p > 0 && std::isspace (static_cast<unsigned char> (s[p - 1])))
        --p;
      if (p == 0 || s[p - 1] != '(')
        {
          pos += needle.size ();
          continue;
        }
      --p;
      while (p > 0 && std::isspace (static_cast<unsigned char> (s[p - 1])))
        --p;
      if (p < 2 || s.compare (p - 2, 2, "if") != 0)
        {
          pos += needle.size ();
          continue;
        }
      if (p >= 3)
        {
          unsigned char before = static_cast<unsigned char> (s[p - 3]);
          if (std::isalnum (before) || before == '_')
            {
              pos += needle.size ();
              continue;
            }
        }

      size_t q = pos + needle.size ();
      while (q < s.size () && std::isspace (static_cast<unsigned char> (s[q])))
        ++q;
      if (q >= s.size () || s[q] != ')')
        {
          pos += needle.size ();
          continue;
        }

      const size_t start = p - 2;
      const size_t length = q + 1 - start;
      s.replace (start, length, "@critical");
      pos = start + 9; /* strlen ("@critical") */
    }

  return s;
}

string restore_source (string s, const string &prefix)
{
  s = restore_critical (s, prefix + "CRITICAL");

  /* Unary atomic reads were written as ~.  Literal tildes from the source
     are still hidden in RAW_TILDE placeholders. */
  std::replace (s.begin (), s.end (), '~', '@');

  const string raw_tilde = prefix + "RAW_TILDE";
  size_t raw_pos = 0;
  while ((raw_pos = s.find (raw_tilde, raw_pos)) != string::npos)
    {
      s.replace (raw_pos, raw_tilde.size (), "~");
      raw_pos += 1;
    }

  for (const OperatorMap &entry : kOperators)
    {
      const string placeholder = prefix + entry.suffix;
      size_t pos = 0;
      while ((pos = s.find (placeholder, pos)) != string::npos)
        {
          s.replace (pos, placeholder.size (), entry.op);
          pos += std::strlen (entry.op);
        }
    }

  return s;
}

int run_capture (const string &binary, const vector<string> &args, string &out)
{
  int fds[2];
  if (pipe (fds) != 0)
    {
      std::perror ("sclang-format: pipe");
      return 1;
    }

  pid_t pid = fork ();
  if (pid < 0)
    {
      std::perror ("sclang-format: fork");
      close (fds[0]);
      close (fds[1]);
      return 1;
    }

  if (pid == 0)
    {
      close (fds[0]);
      if (dup2 (fds[1], STDOUT_FILENO) < 0)
        _exit (127);
      close (fds[1]);

      vector<char *> argv;
      argv.reserve (args.size () + 2);
      argv.push_back (const_cast<char *> (binary.c_str ()));
      for (const string &arg : args)
        argv.push_back (const_cast<char *> (arg.c_str ()));
      argv.push_back (nullptr);

      if (binary.find ('/') != string::npos)
        execv (binary.c_str (), argv.data ());
      else
        execvp (binary.c_str (), argv.data ());

      std::perror ("sclang-format");
      _exit (127);
    }

  close (fds[1]);
  char buffer[8192];
  ssize_t count;
  while ((count = read (fds[0], buffer, sizeof (buffer))) > 0)
    out.append (buffer, static_cast<size_t> (count));
  close (fds[0]);

  int status = 0;
  if (waitpid (pid, &status, 0) < 0)
    {
      std::perror ("sclang-format: waitpid");
      return 1;
    }
  if (WIFEXITED (status))
    return WEXITSTATUS (status);
  return 1;
}

string temp_directory ()
{
#if defined(__CYGWIN__)
  const char *win_temp = getenv ("TEMP");
  if (win_temp == nullptr || *win_temp == '\0')
    win_temp = getenv ("TMP");
  if (win_temp != nullptr && *win_temp != '\0')
    {
      char posix[PATH_MAX];
      if (cygwin_conv_path (CCP_WIN_A_TO_POSIX, win_temp, posix, sizeof (posix)) == 0)
        return string (posix);
    }
#endif

  const char *tmpdir = getenv ("TMPDIR");
  if (tmpdir != nullptr && *tmpdir != '\0')
    return string (tmpdir);
  return string ("/tmp");
}

bool create_temp_file (const string &content, string &path)
{
  string tmpl = temp_directory () + "/sclang-format-XXXXXX.c";
  vector<char> buffer (tmpl.begin (), tmpl.end ());
  buffer.push_back ('\0');

  int fd = mkstemps (buffer.data (), 2);
  if (fd < 0)
    {
      std::perror ("sclang-format: mkstemps");
      return false;
    }
  close (fd);

  path = buffer.data ();
  if (!write_file (path, content))
    {
      unlink (path.c_str ());
      return false;
    }
  return true;
}

bool is_separate_value_option (const string &arg)
{
  return arg == "--fallback-style" || arg == "-fallback-style"
         || arg == "--assume-filename" || arg == "-assume-filename"
         || arg == "--language" || arg == "-language"
         || arg == "--length" || arg == "-length"
         || arg == "--lines" || arg == "-lines"
         || arg == "--offset" || arg == "-offset";
}

struct Input
{
  bool stdin_input;
  string path;
};

struct Config
{
  bool in_place = false;
  bool help = false;
  bool version = false;
  bool style_file = true;
  vector<string> style_options;
  vector<string> forward;
  vector<string> files;
  bool stdin_input = false;
};

string input_directory (const Input &input)
{
  if (input.stdin_input)
    {
      char buf[PATH_MAX];
      if (getcwd (buf, sizeof (buf)) != nullptr)
        return string (buf);
      return string (".");
    }

  string resolved = real_path (input.path);
  if (!resolved.empty ())
    return dir_name (resolved);
  return dir_name (input.path);
}

string default_style_option (const Input &input)
{
  const char *env = getenv ("SCLANG_FORMAT_STYLE");
  if (env != nullptr && *env != '\0' && file_exists (env))
    return string ("--style=file:") + native_path (real_path (env));

  string config = find_project_config (input_directory (input));
  if (config.empty ())
    config = bundled_style ();
  if (!config.empty ())
    return string ("--style=file:") + native_path (config);

  return string ("--style=LLVM");
}

string describe_input (const Input &input)
{
  return input.stdin_input ? string ("<stdin>") : input.path;
}

bool format_one (const Config &config, const string &clang_format,
                 const Input &input, const string &source, string &formatted,
                 string &error)
{
  string prefix;
  string transformed = transform_source (source, prefix);

  string temp_path;
  if (!create_temp_file (transformed, temp_path))
    {
      error = "cannot create temporary file";
      return false;
    }

  vector<string> args = config.forward;
  if (!config.style_options.empty ())
    {
      args.insert (args.end (), config.style_options.begin (),
                   config.style_options.end ());
    }
  else if (config.style_file)
    {
      args.push_back (default_style_option (input));
    }
  args.push_back (native_path (temp_path));

  string output;
  const int status = run_capture (clang_format, args, output);
  unlink (temp_path.c_str ());

  if (status != 0)
    {
      error = "clang-format failed";
      return false;
    }

  formatted = restore_source (output, prefix);
  if (formatted.find (prefix) != string::npos)
    {
      error = "internal error: an unexpanded StainlessC placeholder remains";
      return false;
    }

  return true;
}

bool parse_args (int argc, char **argv, Config &config, string &error)
{
  for (int i = 1; i < argc; ++i)
    {
      string arg = argv[i];

      if (arg == "-i" || arg == "--in-place")
        {
          config.in_place = true;
          continue;
        }
      if (arg == "-h" || arg == "--help")
        {
          config.help = true;
          continue;
        }
      if (arg == "--version")
        {
          config.version = true;
          continue;
        }
      if (arg == "--")
        {
          for (++i; i < argc; ++i)
            config.files.push_back (argv[i]);
          break;
        }
      if (arg == "-")
        {
          config.files.push_back (arg);
          continue;
        }

      if (arg == "--style" || arg == "-style")
        {
          if (i + 1 >= argc)
            {
              error = "--style requires a value";
              return false;
            }
          string value = argv[++i];
          config.style_options.clear ();
          if (value == "file")
            config.style_file = true;
          else
            {
              config.style_file = false;
              config.style_options.push_back (arg);
              config.style_options.push_back (value);
            }
          continue;
        }

      const string style_prefix_1 = "--style=";
      const string style_prefix_2 = "-style=";
      if (arg.compare (0, style_prefix_1.size (), style_prefix_1) == 0
          || arg.compare (0, style_prefix_2.size (), style_prefix_2) == 0)
        {
          string value = arg.substr (arg.find ('=') + 1);
          config.style_options.clear ();
          if (value == "file")
            config.style_file = true;
          else
            {
              config.style_file = false;
              config.style_options.push_back (arg);
            }
          continue;
        }

      if (!arg.empty () && arg[0] == '-')
        {
          config.forward.push_back (arg);
          if (is_separate_value_option (arg))
            {
              if (i + 1 >= argc)
                {
                  error = arg + " requires a value";
                  return false;
                }
              config.forward.push_back (argv[++i]);
            }
          continue;
        }

      config.files.push_back (arg);
    }

  if (config.files.empty ())
    config.stdin_input = true;
  else if (config.files.size () == 1 && config.files[0] == "-")
    config.stdin_input = true;
  else if (std::find (config.files.begin (), config.files.end (), "-")
           != config.files.end ())
    {
      error = "cannot mix stdin (-) with other input files";
      return false;
    }

  if (config.in_place && config.stdin_input)
    {
      error = "--in-place requires a file";
      return false;
    }

  return true;
}

bool write_stdout (const string &data, string &error)
{
  if (data.empty ())
    return true;
  std::cout.write (data.data (), static_cast<std::streamsize> (data.size ()));
  if (!std::cout.good ())
    {
      error = "cannot write standard output";
      return false;
    }
  return true;
}

} // namespace

int main (int argc, char **argv)
{
  Config config;
  string error;

  if (!parse_args (argc, argv, config, error))
    {
      std::cerr << "sclang-format: " << error << "\n";
      return 1;
    }

  if (config.help)
    {
      usage (std::cout);
      return 0;
    }

  const string clang_format = find_clang_format ();

  if (config.version)
    {
      string version_output;
      const int status = run_capture (clang_format, { "--version" }, version_output);
      if (status != 0)
        return status;
      std::cout << "sclang-format (StainlessC) using " << version_output;
      return 0;
    }

  if (config.stdin_input)
    {
      string source;
      if (!read_stdin (source))
        {
          std::cerr << "sclang-format: cannot read standard input\n";
          return 1;
        }

      Input input;
      input.stdin_input = true;
      string formatted;
      if (!format_one (config, clang_format, input, source, formatted, error))
        {
          std::cerr << "sclang-format: " << describe_input (input) << ": "
                    << error << "\n";
          return 1;
        }

      if (!write_stdout (formatted, error))
        {
          std::cerr << "sclang-format: " << error << "\n";
          return 1;
        }
      return 0;
    }

  for (const string &file : config.files)
    {
      Input input;
      input.stdin_input = false;
      input.path = file;

      string source;
      if (!read_file (file, source))
        {
          std::cerr << "sclang-format: " << file << ": cannot read file\n";
          return 1;
        }

      string formatted;
      if (!format_one (config, clang_format, input, source, formatted, error))
        {
          std::cerr << "sclang-format: " << file << ": " << error << "\n";
          return 1;
        }

      if (config.in_place)
        {
          if (!write_file (file, formatted))
            {
              std::cerr << "sclang-format: " << file << ": cannot write file\n";
              return 1;
            }
        }
      else if (!write_stdout (formatted, error))
        {
          std::cerr << "sclang-format: " << error << "\n";
          return 1;
        }
    }

  return 0;
}
