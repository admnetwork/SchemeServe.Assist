// Header — 69px white bar. Logo, global search, "Get quote", user avatar.
const Header = ({ onGetQuote, onUserMenu }) => {
  return (
    <header className="ssk-header">
      <a className="ssk-header__brand" href="#" onClick={(e) => e.preventDefault()}>
        <img src="../../assets/logo-linear.png" alt="SchemeServe" />
      </a>

      <div className="ssk-header__search">
        <div className="ssk-search">
          <i className="fa-light fa-magnifying-glass ssk-search__icon"></i>
          <input className="ssk-search__input" placeholder="Search policies, customers, references…" />
        </div>
        <div className="ssk-search__scope">
          <span>Everything</span>
          <i className="fa-light fa-angle-down"></i>
        </div>
      </div>

      <div className="ssk-header__actions">
        <Button kind="primary" size="md" icon="plus" onClick={onGetQuote}>Get quote</Button>
        <button className="ssk-header__user" onClick={onUserMenu} aria-label="User menu">
          <Avatar initials="EM" size="md" color="purple" />
          <i className="fa-light fa-angle-down"></i>
        </button>
      </div>
    </header>
  );
};
window.Header = Header;
