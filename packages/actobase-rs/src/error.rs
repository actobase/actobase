use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ActobaseError {
    WireFormat(String),
    InvalidInput(String),
    Security(String),
    Http { status: u16, message: String },
    Io(String),
}

impl fmt::Display for ActobaseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::WireFormat(m) => write!(f, "wire format error: {m}"),
            Self::InvalidInput(m) => write!(f, "invalid input: {m}"),
            Self::Security(m) => write!(f, "security error: {m}"),
            Self::Http { status, message } => write!(f, "http {status}: {message}"),
            Self::Io(m) => write!(f, "io error: {m}"),
        }
    }
}

impl std::error::Error for ActobaseError {}

impl From<std::io::Error> for ActobaseError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}

pub type Result<T> = std::result::Result<T, ActobaseError>;
